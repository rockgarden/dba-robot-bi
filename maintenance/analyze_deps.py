#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
audit_deps.py — Maven 三方依赖审核（多信号融合版 · Python 3.12）

信号源：
  S1  mvn dependency:analyze      → 官方 used/undeclared/unused/declared 四象限
  S2  mvn dependency:build-classpath + jar 索引 → class → artifact 精确归属
  S3  jdeps                        → 字节码级 class 依赖，交叉验证 S1
  S4  声明模块 vs 使用模块不一致   → 传递依赖隐患

用法：
  python audit_deps.py <repo_path> [--json out.json] [--no-jdeps] [--no-analyze]

前提：repo_path 下可执行 mvn，JDK 含 jdeps，本地 ~/.m2 有依赖 jar。
"""

from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import zipfile
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from enum import StrEnum
from functools import cache
from pathlib import Path

# ---------- 类型别名（PEP 695） ----------

type Gav = str            # "groupId:artifactId"
type ModuleRel = str      # "module/subdir"（相对仓库根）
type ClassName = str      # "a.b.C"

# ---------- 常量 ----------

_SKIP_DIRS = frozenset({"target", "node_modules", ".git", "dist", ".idea", ".mvn"})
_COORD_RE = re.compile(r"([\w.-]+):([\w.-]+):jar:([\w.-]+):(\w+)")
_IMPORT_RE = re.compile(r"^\s*import\s+(?:static\s+)?([\w.]+?)(?:\.\*)?\s*;", re.M)
_JDEPS_LINE_RE = re.compile(r"^\s*[\w.$]+\s+->\s+([\w.$]+)")


# ---------- 数据模型 ----------

class Grade(StrEnum):
    A_STRONG_REDUNDANT = "A-强冗余候选"
    B_UNDECLARED_USED  = "B-未声明但使用（补声明）"
    C_NEEDS_REVIEW     = "C-声明未用但字节码/import命中（需人工看）"
    D_NORMAL           = "D-正常在用"
    E_OTHER            = "E-其他"


@dataclass(slots=True)
class DepAudit:
    gav: Gav
    grade: Grade
    signals: list[str] = field(default_factory=list)
    used_modules: list[ModuleRel] = field(default_factory=list)


# ---------- 基础设施 ----------

def run(cmd: list[str], cwd: Path, timeout: int = 600) -> subprocess.CompletedProcess[str]:
    return subprocess.run(cmd, cwd=cwd, capture_output=True, text=True,
                          timeout=timeout, check=False)


def walk_files(root: Path, *, suffix: str, prune: frozenset[str] = _SKIP_DIRS):
    """基于 Path.walk 的过滤遍历（3.12）。"""
    for dirpath, dirnames, filenames in root.walk():
        dirnames[:] = [d for d in dirnames if d not in prune]
        for name in filenames:
            if name.endswith(suffix) and not name.startswith(".flattened"):
                yield dirpath / name


def rel_str(p: Path, root: Path) -> str:
    return p.relative_to(root).as_posix()


# ---------- S1: mvn dependency:analyze ----------

def parse_analyze(out: str) -> dict[str, set[Gav]]:
    result: dict[str, set[Gav]] = {
        "used_undeclared": set(),
        "unused_declared": set(),
        "used_declared":   set(),
    }
    section: str | None = None
    for raw in out.splitlines():
        s = raw.strip()
        if "Used undeclared dependencies found" in s:
            section = "used_undeclared"
        elif "Unused declared dependencies found" in s:
            section = "unused_declared"
        elif "Used declared dependencies found" in s:
            section = "used_declared"
        elif section and s.startswith("[WARNING]") and "jar:" in s:
            if m := _COORD_RE.search(s):
                result[section].add(f"{m.group(1)}:{m.group(2)}")
        elif s and not s.startswith("[WARNING]"):
            section = None
    return result


def mvn_analyze(repo: Path) -> dict[str, set[Gav]]:
    p = run(
        ["mvn", "-q", "-B", "dependency:analyze",
         "-DignoreNonCompile=false", "-DignoreUnusedRuntime=false"],
        repo,
    )
    if p.returncode not in (0, 1):
        print(f"[WARN] dependency:analyze rc={p.returncode}\n{p.stderr[:400]}", file=sys.stderr)
    return parse_analyze(p.stdout)


# ---------- S2: classpath + class → artifact 索引 ----------

def mvn_build_classpath(repo: Path) -> list[Path]:
    cp_file = repo / ".audit_cp.txt"
    p = run(["mvn", "-q", "-B", "dependency:build-classpath",
             f"-Dmdep.outputFile={cp_file}"], repo)
    if p.returncode != 0 or not cp_file.exists():
        print(f"[WARN] build-classpath failed: {p.stderr[:300]}", file=sys.stderr)
        return []
    text = cp_file.read_text(errors="ignore").strip()
    cp_file.unlink(missing_ok=True)
    return [Path(x) for x in text.split(os.pathsep)
            if x.endswith(".jar") and Path(x).exists()]


def _ga_from_pom_props(z: zipfile.ZipFile) -> Gav | None:
    """从 jar 内 META-INF/maven/*/*/pom.properties 读取准确的 g:a。"""
    for name in z.namelist():
        if name.endswith("/pom.properties"):
            text = z.read(name).decode("utf-8", errors="ignore")
            g = a = None
            for line in text.splitlines():
                if line.startswith("groupId="):
                    g = line.split("=", 1)[1].strip()
                elif line.startswith("artifactId="):
                    a = line.split("=", 1)[1].strip()
            if g and a:
                return f"{g}:{a}"
    return None


def build_class_index(jars: list[Path]) -> dict[ClassName, Gav]:
    """class → g:a 索引；仅信任 pom.properties 来源，无则跳过。"""
    index: dict[ClassName, Gav] = {}
    for jar in jars:
        try:
            with zipfile.ZipFile(jar) as z:
                ga = _ga_from_pom_props(z)
                if not ga:
                    print(f"[WARN] no pom.properties in {jar.name}, skip",
                          file=sys.stderr)
                    continue
                for n in z.namelist():
                    if n.endswith(".class") and not n.endswith("module-info.class"):
                        index.setdefault(n[:-6].replace("/", "."), ga)
        except Exception:
            continue
    return index


# ---------- S4: import 扫描 + 模块归属 ----------

def scan_java_imports(root: Path) -> dict[str, tuple[set[ClassName], set[str]]]:
    """返回 {rel_file: (exact_imports, wildcard_pkgs)}。"""
    out = {}
    for jf in walk_files(root, suffix=".java"):
        content = jf.read_text(encoding="utf-8", errors="ignore")
        exact, wildcards = set(), set()
        for m in _IMPORT_RE.finditer(content):
            if m.group(0).rstrip().endswith("*;"):
                wildcards.add(m.group(1))
            else:
                exact.add(m.group(1))
        out[rel_str(jf, root)] = (exact, wildcards)
    return out


def make_wildcard_resolver(class_index: dict[ClassName, Gav]):
    """带缓存的通配符展开器（functools.cache）。"""
    @cache
    def resolve(pkg: str) -> frozenset[ClassName]:
        prefix, depth = pkg + ".", pkg.count(".")
        return frozenset(
            cls for cls in class_index
            if cls.startswith(prefix) and cls.count(".") == depth + 1
        )
    return resolve


def module_dirs_from_poms(root: Path) -> list[tuple[ModuleRel, Path]]:
    out = [(rel_str(pom.parent, root), pom)
           for pom in walk_files(root, suffix="pom.xml")]
    out.sort(key=lambda x: -len(x[0]))  # 深目录优先
    return out


def owner_module(rel_file: str, module_dirs: list[tuple[ModuleRel, Path]]) -> ModuleRel:
    for d, _ in module_dirs:
        if d and rel_file.startswith(d + "/"):
            return d
    return ""  # root 兜底


# ---------- S3: jdeps ----------

def jdeps_classes(root: Path) -> set[ClassName]:
    deps: set[ClassName] = set()
    for dirpath, _, _ in root.walk():
        classes = dirpath / "target" / "classes"
        if not classes.is_dir():
            continue
        p = run(["jdeps", "-verbose:class", str(classes)], dirpath, timeout=180)
        if p.returncode != 0:
            continue
        for line in p.stdout.splitlines():
            if m := _JDEPS_LINE_RE.match(line):
                deps.add(m.group(1))
    return deps


# ---------- 主流程 ----------

def main():
    ap = argparse.ArgumentParser(description="Maven 三方依赖审核（多信号融合）")
    ap.add_argument("repo", nargs="?", default=".", help="仓库根目录")
    ap.add_argument("--json", metavar="FILE", help="输出 JSON 报告")
    ap.add_argument("--no-jdeps", action="store_true", help="跳过 jdeps 交叉验证")
    ap.add_argument("--no-analyze", action="store_true", help="跳过 mvn dependency:analyze")
    args = ap.parse_args()

    repo = Path(args.repo).resolve()
    if not repo.is_dir():
        sys.exit(f"Not a directory: {repo}")

    # S1
    off = ({"used_undeclared": set(), "unused_declared": set(), "used_declared": set()}
           if args.no_analyze else mvn_analyze(repo))

    # S2
    jars = mvn_build_classpath(repo)
    class_index = build_class_index(jars)
    resolve_wc = make_wildcard_resolver(class_index)

    # S4
    module_dirs = module_dirs_from_poms(repo)
    java_map = scan_java_imports(repo)

    dep_used_by: dict[Gav, set[ModuleRel]] = defaultdict(set)
    for rel, (exact, wildcards) in java_map.items():
        mod = owner_module(rel, module_dirs)
        classes: set[ClassName] = set(exact)
        for wc in wildcards:
            classes |= resolve_wc(wc)
        for cls in classes:
            if ga := class_index.get(cls):
                dep_used_by[ga].add(mod)

    # S3
    jdeps_ga: set[Gav] = set()
    if not args.no_jdeps:
        for cls in jdeps_classes(repo):
            if ga := class_index.get(cls):
                jdeps_ga.add(ga)

    # 汇总
    all_ga = (off["unused_declared"] | off["used_undeclared"] | off["used_declared"]
              | set(dep_used_by) | jdeps_ga)

    rows: list[DepAudit] = []
    for ga in sorted(all_ga):
        signals = []
        if ga in off["used_undeclared"]: signals.append("S1:used-undeclared")
        if ga in off["unused_declared"]: signals.append("S1:unused-declared")
        if ga in off["used_declared"]:   signals.append("S1:used-declared")
        if ga in dep_used_by:            signals.append(f"S4:import-by-{len(dep_used_by[ga])}mod")
        if ga in jdeps_ga:               signals.append("S3:jdeps-hit")

        if ga in off["unused_declared"] and ga not in dep_used_by and ga not in jdeps_ga:
            grade = Grade.A_STRONG_REDUNDANT
        elif ga in off["used_undeclared"]:
            grade = Grade.B_UNDECLARED_USED
        elif ga in off["unused_declared"]:
            grade = Grade.C_NEEDS_REVIEW
        elif ga in off["used_declared"]:
            grade = Grade.D_NORMAL
        else:
            grade = Grade.E_OTHER

        rows.append(DepAudit(
            gav=ga, grade=grade, signals=signals,
            used_modules=sorted(dep_used_by.get(ga, [])),
        ))

    # 输出
    w_grade, w_gav = 32, 55
    print(f"\n{'分级':<{w_grade}} {'g:a':<{w_gav}} 信号")
    print("-" * 130)
    for r in sorted(rows, key=lambda x: (x.grade.value, x.gav)):
        print(f"{r.grade:<{w_grade}} {r.gav:<{w_gav}} {', '.join(r.signals)}")

    print("\n=== 声明模块 ≠ 使用模块（传递依赖隐患）===")
    for ga, mods in sorted(dep_used_by.items()):
        if len(mods) > 1:
            print(f"{ga}  被 {len(mods)} 个模块使用：{', '.join(sorted(mods))}")

    counts = Counter(r.grade for r in rows)
    print("\n=== 汇总 ===")
    for g in Grade:
        if counts[g]:
            print(f"{g.value}: {counts[g]}")

    if args.json:
        Path(args.json).write_text(json.dumps(
            [{"gav": r.gav, "grade": r.grade.value,
              "signals": r.signals, "used_modules": r.used_modules}
             for r in rows],
            indent=2, ensure_ascii=False,
        ), encoding="utf-8")
        print(f"\n[JSON] 已写入 {args.json}")


if __name__ == "__main__":
    main()