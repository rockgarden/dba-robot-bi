# -*- coding: utf-8 -*-
"""
analyze_deps.py — SuperSonic 三方 Maven 依赖“调用次数 + 依赖度”分析脚本（可复用）

用法:
    python analyze_deps.py [repo_path] [top_n]

    repo_path  仓库根目录（默认英文版仓库根）
    top_n      输出前 N 名（默认 10，本次调用 20）

功能:
    1. 解析仓库全部 pom.xml（含父 POM 继承、属性版本解析、flattened-pom 过滤）
    2. 扫描全部 Java 文件，按“最长包前缀”将 import 归属到具体三方包
    3. 统计每个三方包的: import 数 / 类名调用数 / 反射与配置签名命中数 /
       声明它的模块数(decl) / 实际有 import 的模块数(mdl)
    4. 输出按 (import 数升序, 调用数升序, 声明模块数升序, import 模块数升序)
       排序的 TOP N，并对“0 import 但运行时真用”的依赖给出 reflection 提示

判定提示:
    - import=0, use=0, refl=0  -> 强冗余候选（可删除）
    - import=0, refl>0         -> 运行时/SPI 使用（JDBC 驱动、starter、Class.forName），谨慎
"""
import os
import re
import sys
import xml.etree.ElementTree as ET
from collections import defaultdict

NS = {"m": "http://maven.apache.org/POM/4.0.0"}


def find_files(root, ext):
    """递归收集文件，跳过构建产物目录与 flattened-pom 生成物。"""
    out = []
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if d not in ("target", "node_modules", ".git", "dist")]
        for f in filenames:
            if f.endswith(ext) and not f.startswith(".flattened"):
                out.append(os.path.join(dirpath, f))
    return out


def parse_pom(path):
    """返回一个 pom 的解析结果: {gav, deps, modules, packaging, path}。"""
    try:
        tree = ET.parse(path)
    except Exception as e:
        print(f"PARSE FAIL {path}: {e}", file=sys.stderr)
        return None
    root = tree.getroot()
    groupId = root.findtext("m:groupId", namespaces=NS) or root.findtext("m:parent/m:groupId", namespaces=NS)
    artifactId = root.findtext("m:artifactId", namespaces=NS)
    version = root.findtext("m:version", namespaces=NS) or root.findtext("m:parent/m:version", namespaces=NS)
    gav = (
        groupId.strip() if groupId else None,
        artifactId.strip() if artifactId else None,
        version.strip() if version else None,
    )
    packaging = (root.findtext("m:packaging", namespaces=NS) or "jar").strip()
    modules = []
    me = root.find("m:modules", NS)
    if me is not None:
        modules = [m.text.strip() for m in me.findall("m:module", NS)]
    deps = []
    de = root.find("m:dependencies", NS)
    if de is not None:
        for dep in de.findall("m:dependency", NS):
            g = (dep.findtext("m:groupId", namespaces=NS) or "").strip()
            a = (dep.findtext("m:artifactId", namespaces=NS) or "").strip()
            v = (dep.findtext("m:version", namespaces=NS) or "").strip()
            scope = (dep.findtext("m:scope", namespaces=NS) or "compile").strip()
            deps.append({"g": g, "a": a, "v": v, "scope": scope})
    return {"gav": gav, "deps": deps, "modules": modules, "packaging": packaging, "path": path}


# artifactId -> 可能对应的 Java 包前缀（越具体越好，用于最长前缀归属）
AMAP = {
    "spring-boot-starter-web": ["org.springframework.web", "org.springframework.boot"],
    "spring-boot-starter-jdbc": ["org.springframework.jdbc"],
    "spring-boot-starter-validation": ["jakarta.validation", "org.springframework.validation"],
    "spring-boot-autoconfigure-processor": ["org.springframework.boot"],
    "spring-boot-properties-migrator": ["org.springframework.boot"],
    "spring-boot-starter-test": ["org.springframework.test", "org.junit.jupiter", "org.mockito", "org.assertj"],
    "spring-boot-starter": ["org.springframework.boot"],
    "spring-boot-autoconfigure": ["org.springframework.boot"],
    "spring-web": ["org.springframework.web"],
    "spring-webmvc": ["org.springframework.web"],
    "spring-context": ["org.springframework"],
    "spring-beans": ["org.springframework.beans"],
    "spring-core": ["org.springframework"],
    "spring-aop": ["org.springframework.aop"],
    "spring-jdbc": ["org.springframework.jdbc"],
    "spring-tx": ["org.springframework.transaction"],
    "spring-test": ["org.springframework.test"],
    "mybatis-plus-boot-starter": ["com.baomidou"],
    "mybatis-plus-extension": ["com.baomidou"],
    "mybatis-plus-spring-boot3-starter": ["com.baomidou"],
    "mybatis-spring": ["org.mybatis"],
    "mybatis": ["org.apache.ibatis"],
    "mybatis-plus-annotation": ["com.baomidou"],
    "junit-jupiter": ["org.junit.jupiter"],
    "junit-jupiter-api": ["org.junit.jupiter"],
    "junit-jupiter-engine": ["org.junit.jupiter"],
    "junit-pioneer": ["org.junitpioneer"],
    "junit": ["org.junit", "junit.framework"],
    "junit-platform-launcher": ["org.junit.platform"],
    "testng": ["org.testng"],
    "mockito-core": ["org.mockito"],
    "mockito-inline": ["org.mockito"],
    "mockito-junit-jupiter": ["org.mockito"],
    "assertj-core": ["org.assertj"],
    "hamcrest": ["org.hamcrest"],
    "commons-lang3": ["org.apache.commons.lang3"],
    "commons-collections4": ["org.apache.commons.collections4"],
    "commons-codec": ["org.apache.commons.codec"],
    "commons-io": ["org.apache.commons.io"],
    "commons-compress": ["org.apache.commons.compress"],
    "commons-text": ["org.apache.commons.text"],
    "guava": ["com.google.common"],
    "gson": ["com.google.gson"],
    "jackson-databind": ["com.fasterxml.jackson.databind"],
    "jackson-core": ["com.fasterxml.jackson.core"],
    "jackson-annotations": ["com.fasterxml.jackson.annotation"],
    "jackson-datatype-jsr310": ["com.fasterxml.jackson.datatype.jsr310"],
    "jackson-dataformat-yaml": ["com.fasterxml.jackson.dataformat.yaml"],
    "jjwt": ["io.jsonwebtoken"],
    "jjwt-api": ["io.jsonwebtoken"],
    "jjwt-impl": ["io.jsonwebtoken"],
    "jjwt-jackson": ["io.jsonwebtoken"],
    "java-jwt": ["com.auth0"],
    "langchain4j-parent": [],
    "langchain4j": ["dev.langchain4j"],
    "langchain4j-core": ["dev.langchain4j"],
    "langchain4j-open-ai": ["dev.langchain4j.model.openai", "dev.langchain4j"],
    "langchain4j-azure-open-ai": ["dev.langchain4j.model.azure"],
    "langchain4j-http-client": ["dev.langchain4j.http"],
    "langchain4j-anthropic": ["dev.langchain4j.model.anthropic"],
    "langchain4j-chatglm": ["dev.langchain4j.model.chatglm", "dev.langchain4j.community"],
    "langchain4j-chroma": ["dev.langchain4j.store.embedding.chroma", "dev.langchain4j"],
    "langchain4j-milvus": ["dev.langchain4j.store.embedding.milvus", "dev.langchain4j.community.store.embedding.milvus"],
    "langchain4j-opensearch": ["dev.langchain4j.store.embedding.opensearch"],
    "langchain4j-pgvector": ["dev.langchain4j.store.embedding.pgvector"],
    "langchain4j-qdrant": ["dev.langchain4j.store.embedding.qdrant"],
    "langchain4j-local-ai": ["dev.langchain4j.model.localai", "dev.langchain4j"],
    "langchain4j-ollama": ["dev.langchain4j.model.ollama", "dev.langchain4j"],
    "langchain4j-embeddings": ["dev.langchain4j.model.embedding", "dev.langchain4j.embedding"],
    "langchain4j-embeddings-bge-small-zh": ["dev.langchain4j.model.embedding.bge.small.zh", "dev.langchain4j.model.embedding"],
    "langchain4j-embeddings-all-minilm-l6-v2-q": ["dev.langchain4j.model.embedding.all.minilm.l6.v2.quantized", "dev.langchain4j.model.embedding"],
    "okhttp": ["okhttp3"],
    "okio": ["okio"],
    "okhttp-sse": ["okhttp3"],
    "retrofit": ["retrofit2"],
    "jsqlparser": ["net.sf.jsqlparser"],
    "calcite-core": ["org.apache.calcite"],
    "avatica-core": ["org.apache.calcite.avatica"],
    "h2": ["org.h2"],
    "mysql-connector-j": ["com.mysql.cj", "com.mysql.jdbc"],
    "mysql-connector-java": ["com.mysql.cj", "com.mysql.jdbc"],
    "postgresql": ["org.postgresql"],
    "clickhouse-jdbc": ["com.clickhouse.jdbc", "ru.yandex.clickhouse"],
    "starrocks": ["com.starrocks"],
    "presto-jdbc": ["io.prestosql", "com.facebook.presto", "io.trino"],
    "trino-jdbc": ["io.trino"],
    "kyuubi-hive-jdbc": ["org.apache.kyuubi"],
    "duckdb_jdbc": ["org.duckdb"],
    "duckdb-jdbc": ["org.duckdb"],
    "DmJdbcDriver18": ["dm.jdbc"],
    "flight-sql": ["org.apache.arrow.flight.sql", "org.apache.arrow.flight"],
    "arrow-jdbc": ["org.apache.arrow.adapter.jdbc", "org.apache.arrow"],
    "lombok": ["lombok"],
    "slf4j-api": ["org.slf4j"],
    "slf4j-reload4j": ["org.apache.log4j", "org.slf4j"],
    "slf4j-log4j12": ["org.apache.log4j", "org.slf4j"],
    "log4j": ["org.apache.log4j"],
    "log4j-slf4j-impl": ["org.apache.logging.slf4j", "org.slf4j"],
    "logback-classic": ["ch.qos.logback"],
    "mapstruct": ["org.mapstruct"],
    "mapstruct-processor": ["org.mapstruct"],
    "aspectjweaver": ["org.aspectj"],
    "swagger-annotations-jakarta": ["io.swagger.v3"],
    "knife4j-openapi3-jakarta-spring-boot-starter": ["io.swagger.v3"],
    "springdoc-openapi": ["org.springdoc"],
    "jakarta.validation-api": ["jakarta.validation"],
    "validation-api": ["javax.validation", "jakarta.validation"],
    "jakarta.xml.bind-api": ["jakarta.xml.bind"],
    "servlet-api": ["javax.servlet"],
    "jsp-api": ["javax.servlet.jsp"],
    "jakarta.servlet-api": ["jakarta.servlet"],
    "transaction-api": ["javax.transaction"],
    "hikaricp": ["com.zaxxer.hikari"],
    "druid": ["com.alibaba.druid"],
    "fastjson": ["com.alibaba.fastjson"],
    "fastjson2": ["com.alibaba.fastjson2"],
    "caffeine": ["com.github.benmanes.caffeine"],
    "Caffeine": ["com.github.benmanes.caffeine"],
    "redisson": ["org.redisson"],
    "lettuce-core": ["io.lettuce"],
    "jedis": ["redis.clients"],
    "spring-data-redis": ["org.springframework.data.redis"],
    "httpclient5": ["org.apache.hc.client5", "org.apache.hc.core5"],
    "httpclient": ["org.apache.http"],
    "httpcore": ["org.apache.http"],
    "protobuf-java": ["com.google.protobuf"],
    "grpc-api": ["io.grpc"],
    "grpc-core": ["io.grpc"],
    "grpc-netty": ["io.grpc"],
    "grpc-protobuf": ["io.grpc"],
    "grpc-stub": ["io.grpc"],
    "grpc-bom": [],
    "kafka-clients": ["org.apache.kafka"],
    "spring-kafka": ["org.springframework.kafka"],
    "netty-all": ["io.netty"],
    "netty": ["io.netty"],
    "poi": ["org.apache.poi"],
    "poi-ooxml": ["org.apache.poi.xssf"],
    "poi-ooxml-schemas": ["org.openxmlformats.schemas", "org.apache.poi.xssf"],
    "easyexcel": ["com.alibaba.excel"],
    "jsoup": ["org.jsoup"],
    "snakeyaml": ["org.yaml"],
    "yaml": ["org.yaml"],
    "tomlj": ["org.tomlj"],
    "stax2-api": ["org.codehaus.stax2"],
    "woodstox-core": ["com.ctc.wstx"],
    "jgrapht-core": ["org.jgrapht"],
    "dozer-core": ["com.github.dozermapper"],
    "transmittable-thread-local": ["com.alibaba.ttl"],
    "xk-time": ["com.xkzhangsan.time"],
    "hanlp": ["com.hankcs"],
    "ST4": ["org.stringtemplate.v4"],
    "tokenizers": ["ai.djl.huggingface.tokenizers"],
    "aws-java-sdk": ["com.amazonaws.services", "com.amazonaws"],
    "hadoop-common": ["org.apache.hadoop"],
    "hadoop-hdfs": ["org.apache.hadoop.hdfs", "org.apache.hadoop"],
    "hive-jdbc": ["org.apache.hive"],
    "pagehelper": ["com.github.pagehelper"],
    "pagehelper-spring-boot-starter": ["com.github.pagehelper.autoconfigure", "com.github.pagehelper"],
    "zookeeper": ["org.apache.zookeeper"],
    "curator-recipes": ["org.apache.curator"],
    "curator-framework": ["org.apache.curator"],
    "jetty-util": ["org.eclipse.jetty.util", "org.mortbay.util"],
    "junit-jupiter-params": ["org.junit.jupiter.params"],
    "jmh-core": ["org.openjdk.jmh"],
    "json-path": ["com.jayway.jsonpath"],
    "jsonassert": ["org.skyscreamer.jsonassert"],
    "testcontainers": ["org.testcontainers"],
    "awaitility": ["org.awaitility"],
    "assertj": ["org.assertj"],
}

# 反射/配置签名：每个 artifact 的“非 import 使用信号”
SIGS = {
    "junit": [r"@Test"],
    "mockito-inline": [r"Mockito\.|mock\(|when\(|verify\("],
    "mockito-core": [r"Mockito\.|mock\(|when\(|verify\("],
    "poi": [r"HSSFWorkbook|XSSFWorkbook|SXSSFWorkbook|Workbook\b"],
    "poi-ooxml": [r"HSSFWorkbook|XSSFWorkbook|SXSSFWorkbook|Workbook\b"],
    "poi-ooxml-schemas": [r"org\.openxmlformats"],
    "easyexcel": [r"EasyExcel\.|ExcelWriter"],
    "h2": [r"jdbc:h2:"],
    "mysql-connector-j": [r"jdbc:mysql:", r"com\.mysql\.cj\.jdbc\.Driver"],
    "postgresql": [r"jdbc:postgresql:", r"org\.postgresql\.Driver"],
    "clickhouse-jdbc": [r"jdbc:clickhouse:", r"ClickHouseDriver"],
    "duckdb_jdbc": [r"jdbc:duckdb:", r"org\.duckdb\.DuckDBDriver"],
    "DmJdbcDriver18": [r"jdbc:dm:", r"dm\.jdbc\.driver"],
    "presto-jdbc": [r"jdbc:presto:", r"PrestoDriver"],
    "trino-jdbc": [r"jdbc:trino:", r"TrinoDriver"],
    "kyuubi-hive-jdbc": [r"jdbc:kyuubi:", r"KyuubiHiveDriver"],
    "dozer-core": [r"DozerBeanMapper|Mapper\.wrapper|dozer"],
    "pagehelper": [r"PageHelper\.|startPage\(|PageInfo"],
    "pagehelper-spring-boot-starter": [r"PageHelper\.|startPage\(|PageInfo"],
    "transmittable-thread-local": [r"TransmittableThreadLocal|TtlRunnable|TtlExecutors"],
    "jjwt": [r"Jwts\.|Jwts\.parser"],
    "avatica-core": [r"avatica|Avatica"],
    "jgrapht-core": [r"org\.jgrapht|Graphs\.|DefaultDirectedGraph"],
    "stax2-api": [r"org\.codehaus\.stax2|XMLInputFactory2"],
    "zookeeper": [r"ZooKeeper|CuratorFramework"],
    "hadoop-common": [r"org\.apache\.hadoop|FileSystem\.get|Configuration"],
    "hadoop-hdfs": [r"org\.apache\.hadoop|FileSystem\.get|Configuration"],
    "jetty-util": [r"org\.eclipse\.jetty|org\.mortbay"],
    "json-path": [r"JsonPath\.|DocumentContext"],
    "junit-pioneer": [r"org\.junitpioneer|@DefaultLocale|@DefaultTimeZone"],
    "testng": [r"org\.testng|@Test"],
    "servlet-api": [r"javax\.servlet\.http|HttpServlet"],
    "jsp-api": [r"javax\.servlet\.jsp|PageContext"],
    "xk-time": [r"XkTime|DateTimeUtil"],
    "hanlp": [r"com\.hankcs|HanLP"],
    "tokenizers": [r"tokenizers|BertTokenizer"],
    "ST4": [r"StringTemplate|STGroup"],
    "aws-java-sdk": [r"com\.amazonaws|AmazonS3|AWSCredentials"],
    "protobuf-java": [r"com\.google\.protobuf|GeneratedMessageV3|ProtobufJava"],
    "caffeine": [r"Caffeine\.newBuilder|CacheLoader|com\.github\.benmanes\.caffeine"],
    "gson": [r"Gson\(|Gson\.|fromJson|toJson"],
    "commons-codec": [r"Base64\.|DigestUtils|Hex\.encodeHex"],
    "commons-compress": [r"org\.apache\.commons\.compress|ZipArchive|GzipCompressor"],
    "guava": [r"com\.google\.common|Lists\.|Maps\.|Joiner\.|Splitter\."],
    "jackson-datatype-jsr310": [r"JavaTimeModule|LocalDateTimeSerializer"],
    "jackson-dataformat-yaml": [r"YAMLMapper|YamlFactory|YAMLParser"],
    "druid": [r"DruidDataSource|com\.alibaba\.druid|DruidPooledConnection"],
    "slf4j-api": [r"LoggerFactory\.|Logger\.|@Slf4j"],
    "slf4j-reload4j": [r"org\.apache\.log4j|PropertyConfigurator|reload4j"],
    "slf4j-log4j12": [r"org\.apache\.log4j|PropertyConfigurator"],
    "log4j": [r"org\.apache\.log4j|Logger\.getLogger"],
    "log4j-slf4j-impl": [r"org\.apache\.logging\.slf4j"],
    "aspectjweaver": [r"org\.aspectj|@Aspect|@Before|@After|@Around"],
    "jsqlparser": [r"CCJSqlParserUtil|net\.sf\.jsqlparser"],
    "calcite-core": [r"org\.apache\.calcite|RelBuilder|FrameworkConfig"],
    "knife4j-openapi3-jakarta-spring-boot-starter": [r"knife4j|io\.swagger\.v3|@Tag\(|@Operation"],
    "spring-boot-starter-test": [r"@SpringBootTest|@ExtendWith|@MockBean|@DataJpaTest"],
    "mybatis-plus-spring-boot3-starter": [r"com\.baomidou|org\.apache\.ibatis|@Mapper|IService|BaseMapper"],
    "mybatis": [r"org\.apache\.ibatis"],
    "mybatis-spring": [r"org\.mybatis"],
    "flight-sql": [r"FlightSql|FlightClient|ArrowFlight"],
    "arrow-jdbc": [r"JdbcToArrow|ArrowVectorIterator"],
    "langchain4j-open-ai": [r"OpenAiChatModel|OpenAiStreamingChatModel"],
    "langchain4j-local-ai": [r"LocalAiChatModel"],
    "langchain4j-ollama": [r"OllamaChatModel|OllamaEmbeddingModel"],
    "langchain4j-embeddings": [r"EmbeddingModel|EmbeddingStore"],
    "langchain4j-embeddings-bge-small-zh": [r"BgeSmallZh"],
    "langchain4j-embeddings-all-minilm-l6-v2-q": [r"AllMiniLmL6V2"],
    "langchain4j-chroma": [r"Chroma|chroma"],
    "langchain4j-milvus": [r"Milvus|milvus"],
    "langchain4j-opensearch": [r"OpenSearch|opensearch"],
    "langchain4j-pgvector": [r"PgVector|pgvector"],
    "langchain4j-qdrant": [r"Qdrant|qdrant"],
    "langchain4j": [r"ChatLanguageModel|LangChain4j|AiServices"],
    "spring-boot-starter-web": [r"org\.springframework\.web|RestController|@Controller"],
    "spring-context": [r"org\.springframework\.context|@Component|@Service|@Bean"],
    "spring-core": [r"org\.springframework\.[a-z]"],
    "spring-boot-autoconfigure-processor": [r"org\.springframework\.boot"],
    "spring-boot-properties-migrator": [r"org\.springframework\.boot"],
    "spring-boot-starter-jdbc": [r"org\.springframework\.jdbc"],
    "spring-boot-starter-validation": [r"jakarta\.validation|@Valid"],
    "spring-test": [r"org\.springframework\.test|@SpringBootTest"],
    "jakarta.validation-api": [r"jakarta\.validation|@Valid"],
    "fastjson": [r"JSON\.|JSONObject|JSONArray|com\.alibaba\.fastjson"],
    "guava": [r"com\.google\.common|Lists\.|Maps\.|Joiner\.|Splitter\."],
    "lombok": [r"@Data|@Slf4j|@Getter|@Setter|@Builder|@AllArgsConstructor|@NoArgsConstructor"],
    "h2": [r"jdbc:h2:"],
    "grpc-api": [r"io\.grpc|ServerBuilder|ManagedChannel"],
    "grpc-core": [r"io\.grpc|ServerBuilder|ManagedChannel"],
    "grpc-netty": [r"io\.grpc|ServerBuilder|NettyServerBuilder"],
    "grpc-protobuf": [r"io\.grpc\.protobuf|ProtoUtils"],
    "grpc-stub": [r"io\.grpc\.stub|AbstractStub|CallCredentials"],
}


def import_prefix_counts(artifact_id, imports):
    """返回该 artifact 匹配的 import 集合（按其包前缀）。"""
    prefixes = AMAP.get(artifact_id, [])
    matched = set()
    for imp in imports:
        for p in prefixes:
            if imp == p or imp.startswith(p + "."):
                matched.add(imp)
                break
    return matched


def main():
    repo = sys.argv[1] if len(sys.argv) > 1 else r"D:\git\supersonic-en"
    top_n = int(sys.argv[2]) if len(sys.argv) > 2 else 10
    repo = os.path.abspath(repo)

    poms = find_files(repo, "pom.xml")
    parsed = {}
    for p in poms:
        r = parse_pom(p)
        if r:
            parsed[p] = r

    # 属性表：pom 定义的所有 <properties>
    prop_defs = {}
    for p in parsed:
        try:
            tree = ET.parse(p)
        except Exception:
            continue
        pe = tree.getroot().find("m:properties", NS)
        if pe is not None:
            for child in pe:
                if child.text:
                    prop_defs.setdefault(child.tag.split("}")[-1], set()).add(p)

    def lookup_prop(name, from_path=None):
        order = []
        if from_path:
            d = os.path.dirname(from_path)
            while True:
                cand = os.path.join(d, "pom.xml")
                if os.path.exists(cand):
                    order.append(cand)
                parent_dir = os.path.dirname(d)
                if parent_dir == d:
                    break
                d = parent_dir
            root_pom = os.path.join(repo, "pom.xml")
            if os.path.exists(root_pom) and root_pom not in order:
                order.append(root_pom)
        for cand in order:
            try:
                tree = ET.parse(cand)
                pe = tree.getroot().find("m:properties", NS)
                if pe is not None:
                    for child in pe:
                        if child.tag.split("}")[-1] == name and child.text:
                            return child.text.strip()
            except Exception:
                pass
        for cand in sorted(prop_defs.get(name, [])):
            try:
                tree = ET.parse(cand)
                pe = tree.getroot().find("m:properties", NS)
                if pe is not None:
                    for child in pe:
                        if child.tag.split("}")[-1] == name and child.text:
                            return child.text.strip()
            except Exception:
                pass
        return name

    def resolve_version(v, from_path=None):
        if not v:
            return ""
        vv = v
        seen = set()
        while vv.startswith("${") and vv.endswith("}") and vv not in seen:
            seen.add(vv)
            vv = lookup_prop(vv[2:-1], from_path)
        return vv

    # 内部模块 gav 集合（用于排除自身模块依赖）
    internal = set()
    for r in parsed.values():
        if r["gav"][0] and r["gav"][1]:
            internal.add(r["gav"][0] + ":" + r["gav"][1])

    # 收集三方依赖声明
    third = {}
    all_poms = {}
    for p, r in parsed.items():
        all_poms[r["gav"]] = p
    for p, r in parsed.items():
        if r["packaging"] == "pom":
            continue
        mod = os.path.relpath(p, repo)
        for dep in r["deps"]:
            key = (dep["g"], dep["a"])
            if not dep["g"] or not dep["a"]:
                continue
            if key[0] + ":" + key[1] in internal:
                continue
            rec = third.setdefault(key, {"count": 0, "usage": 0, "refl": 0,
                                          "modules": set(), "scopes": set(), "version": ""})
            rec["modules"].add(mod)
            rec["scopes"].add(dep["scope"])
            if dep["v"]:
                rv = resolve_version(dep["v"], p)
                if rv and rv != dep["v"]:
                    if len(rv) > len(rec["version"]):
                        rec["version"] = rv
                else:
                    rec["version"] = dep["v"]

    # 收集全部 Java 代码（去掉 import 行，用于调用次数统计）
    all_imports = set()
    java_contents = []
    for jf in find_files(repo, ".java"):
        try:
            with open(jf, encoding="utf-8", errors="ignore") as f:
                content = f.read()
        except Exception:
            continue
        for m in re.finditer(r"^\s*import\s+(?:static\s+)?([\w.]+?)(?:\.\*)?\s*;", content, re.M):
            all_imports.add(m.group(1))
        content = re.sub(r"^\s*import\s+(?:static\s+)?[\w.]+?(?:\.\*)?\s*;\s*$", "", content, flags=re.M)
        java_contents.append(content)
    joined = "\n".join(java_contents)

    # 最长包前缀归属: import -> 归属 artifact
    prefix_owner = defaultdict(list)
    for key in third:
        for p in AMAP.get(key[1], []):
            if len(p) >= 3:
                prefix_owner[p].append(key)

    attributed = defaultdict(list)  # key -> imports
    for imp in all_imports:
        best, bestlen = [], 0
        for p, keys in prefix_owner.items():
            if imp == p or imp.startswith(p + "."):
                if len(p) > bestlen:
                    best, bestlen = list(keys), len(p)
                elif len(p) == bestlen:
                    best.extend(keys)
        for k in set(best):
            attributed[k].append(imp)

    def simple_names(imp):
        parts = imp.split(".")
        return [parts[-1]] if parts else []

    for key, rec in third.items():
        imps = attributed[key]
        rec["import_count"] = len(imps)
        usage, used_names = 0, set()
        for imp in imps:
            for n in simple_names(imp):
                if n in used_names:
                    continue
                used_names.add(n)
                usage += len(re.findall(r"(?<![\w.])" + re.escape(n) + r"(?![\w])", joined))
        rec["usage"] = usage
        refl = 0
        for pat in SIGS.get(key[1], []):
            refl += len(re.findall(pat, joined))
        rec["refl"] = refl

    # 父 POM 链: 模块实际声明的依赖集合（含继承）
    parent_cache = {}

    def parent_of(p):
        if p in parent_cache:
            return parent_cache[p]
        par = None
        try:
            tree = ET.parse(p)
            pel = tree.getroot().find("m:parent", NS)
            if pel is not None:
                pg = pel.findtext("m:groupId", namespaces=NS)
                pa = pel.findtext("m:artifactId", namespaces=NS)
                pv = pel.findtext("m:version", namespaces=NS)
                par = all_poms.get((pg, pa, pv))
        except Exception:
            par = None
        parent_cache[p] = par
        return par

    inherited_deps = {}
    for p, r in parsed.items():
        if r["packaging"] == "pom" or not r["gav"][1]:
            continue
        mod = os.path.relpath(p, repo)
        cur, seen, deps = p, set(), set()
        while cur and cur not in seen:
            seen.add(cur)
            cr = parsed.get(cur)
            if cr:
                for d in cr["deps"]:
                    deps.add((d["g"], d["a"]))
            cur = parent_of(cur)
        inherited_deps[mod] = deps

    # 每个模块实际 import 了三方包中的哪些
    mod_imports = defaultdict(set)
    for jf in find_files(repo, ".java"):
        rel = os.path.relpath(jf, repo).replace(os.sep, "/")
        owner = None
        for mod in inherited_deps:
            moddir = os.path.dirname(mod).replace(os.sep, "/")
            if rel.startswith(moddir + "/"):
                if owner is None or len(moddir) > len(owner[0]):
                    owner = (moddir, mod)
        if not owner:
            continue
        try:
            with open(jf, encoding="utf-8", errors="ignore") as f:
                content = f.read()
        except Exception:
            continue
        for imp in re.finditer(r"^\s*import\s+(?:static\s+)?([\w.]+?)(?:\.\*)?\s*;", content, re.M):
            ip = imp.group(1)
            best, bestlen = [], 0
            for p, keys in prefix_owner.items():
                if ip == p or ip.startswith(p + "."):
                    if len(p) > bestlen:
                        best, bestlen = list(keys), len(p)
                    elif len(p) == bestlen:
                        best.extend(keys)
            for k in set(best):
                mod_imports[owner[1]].add(k)

    rows = []
    for key, rec in third.items():
        g, a = key
        rows.append({
            "group": g, "artifact": a, "version": rec["version"],
            "import_count": rec["import_count"], "usage": rec["usage"], "refl": rec["refl"],
            "declared_by": sum(1 for mod, deps in inherited_deps.items() if key in deps),
            "imported_modules": sum(1 for mod, ks in mod_imports.items() if key in ks),
            "modules": ",".join(sorted(rec["modules"])),
            "scopes": ",".join(sorted(rec["scopes"])),
        })

    rows.sort(key=lambda r: (r["import_count"], r["usage"], r["declared_by"], r["imported_modules"]))
    print(f"{'#':>3} {'artifact':<40} {'imp':>4} {'use':>5} {'refl':>4} {'decl':>4} {'mdl':>4} scope")
    for i, r in enumerate(rows, 1):
        print(f"{i:>3} {r['artifact']:<40} {r['import_count']:>4} {r['usage']:>5} {r['refl']:>4} {r['declared_by']:>4} {r['imported_modules']:>4} {r['scopes']}")

    print()
    print("=== TOP %d 调用次数少、依赖度低的三方包 ===" % min(top_n, len(rows)))
    for r in rows[:top_n]:
        print(f"{r['group']}:{r['artifact']}:{r['version']} | "
              f"imp={r['import_count']} use={r['usage']} refl={r['refl']} "
              f"decl={r['declared_by']} mdl={r['imported_modules']} | {r['modules']}")


if __name__ == "__main__":
    main()
