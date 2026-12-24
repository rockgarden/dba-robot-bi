package com.tencent.supersonic.headless.chat.mapper;

import java.util.ArrayDeque;
import java.util.Deque;

/**
 * 对聊天模型输出的路由 JSON 进行尽力而为的恢复。
 *
 * <p>模型偶尔会在 {@code reason} 等自由格式字段中，给术语加上未转义的 ASCII 引号。
 * 路由载荷在其他方面仍是有效 JSON。仅转义这些引号对于这种常见故障模式是安全的，
 * 并且调用方随后始终会执行严格的 JSON 解析以及白名单/schema 校验。
 */
final class RouteJsonOutputParser {

    private RouteJsonOutputParser() {
    }

    static String escapeUnescapedQuotesInStrings(String json) {
        if (json == null || json.isEmpty()) {
            return json;
        }
        StringBuilder escaped = new StringBuilder(json.length() + 16);
        Deque<Character> containers = new ArrayDeque<>();
        boolean inString = false;
        boolean stringIsKey = false;
        boolean escaping = false;
        for (int i = 0; i < json.length(); i++) {
            char c = json.charAt(i);
            if (!inString) {
                escaped.append(c);
                if (c == '{' || c == '[') {
                    containers.push(c);
                } else if (c == '}' || c == ']') {
                    if (!containers.isEmpty()) {
                        containers.pop();
                    }
                } else if (c == '"') {
                    inString = true;
                    stringIsKey = isObjectKeyPosition(json, i, containers);
                    escaping = false;
                }
                continue;
            }
            if (escaping) {
                escaped.append(c);
                escaping = false;
                continue;
            }
            if (c == '\\') {
                escaped.append(c);
                escaping = true;
                continue;
            }
            if (c != '"') {
                escaped.append(c);
                continue;
            }
            if (isStructuralClosingQuote(json, i, stringIsKey, containers)) {
                escaped.append(c);
                inString = false;
                stringIsKey = false;
            } else {
                escaped.append("\\\"");
            }
        }
        return escaped.toString();
    }

    private static boolean isObjectKeyPosition(String json, int quoteIndex,
            Deque<Character> containers) {
        if (containers.isEmpty() || containers.peek() != '{') {
            return false;
        }
        int previous = previousNonWhitespace(json, quoteIndex - 1);
        return previous >= 0 && (json.charAt(previous) == '{' || json.charAt(previous) == ',');
    }

    private static boolean isStructuralClosingQuote(String json, int quoteIndex,
            boolean stringIsKey, Deque<Character> containers) {
        int next = nextNonWhitespace(json, quoteIndex + 1);
        if (next < 0) {
            return true;
        }
        char nextChar = json.charAt(next);
        if (stringIsKey) {
            return nextChar == ':';
        }
        if (nextChar == '}' || nextChar == ']') {
            return true;
        }
        if (nextChar != ',') {
            return false;
        }
        int afterComma = nextNonWhitespace(json, next + 1);
        if (afterComma < 0) {
            return true;
        }
        char container = containers.isEmpty() ? '\0' : containers.peek();
        if (container == '{') {
            if (json.charAt(afterComma) == '}') {
                return true;
            }
            return looksLikeObjectKey(json, afterComma);
        }
        if (container == '[') {
            char after = json.charAt(afterComma);
            return after == '{' || after == '[' || after == '"' || after == ']'
                    || after == '-' || Character.isDigit(after)
                    || after == 't' || after == 'f' || after == 'n';
        }
        return true;
    }

    private static boolean looksLikeObjectKey(String json, int index) {
        if (index >= json.length() || json.charAt(index) != '"') {
            return false;
        }
        boolean escaping = false;
        for (int i = index + 1; i < json.length(); i++) {
            char c = json.charAt(i);
            if (escaping) {
                escaping = false;
            } else if (c == '\\') {
                escaping = true;
            } else if (c == '"') {
                int after = nextNonWhitespace(json, i + 1);
                return after >= 0 && json.charAt(after) == ':';
            }
        }
        return false;
    }

    private static int previousNonWhitespace(String text, int from) {
        for (int i = from; i >= 0; i--) {
            if (!Character.isWhitespace(text.charAt(i))) {
                return i;
            }
        }
        return -1;
    }

    private static int nextNonWhitespace(String text, int from) {
        for (int i = from; i < text.length(); i++) {
            if (!Character.isWhitespace(text.charAt(i))) {
                return i;
            }
        }
        return -1;
    }
}
