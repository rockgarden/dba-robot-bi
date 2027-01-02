package com.tencent.supersonic.chat.server.service.impl;

import com.alibaba.fastjson2.JSON;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.google.common.collect.Lists;
import com.tencent.supersonic.chat.api.pojo.IntentDecision;
import com.tencent.supersonic.chat.api.pojo.request.ChatExecuteReq;
import com.tencent.supersonic.chat.api.pojo.request.ChatParseReq;
import com.tencent.supersonic.chat.api.pojo.request.ChatPaseAndExecuteReq;
import com.tencent.supersonic.chat.api.pojo.request.ChatQueryDataReq;
import com.tencent.supersonic.chat.api.pojo.response.ChatParseResp;
import com.tencent.supersonic.chat.api.pojo.response.ChatPaseAndExecuteResp;
import com.tencent.supersonic.chat.api.pojo.response.QueryOverallStatus;
import com.tencent.supersonic.chat.api.pojo.response.QueryResult;
import com.tencent.supersonic.chat.api.pojo.response.RequirementOutcome;
import com.tencent.supersonic.chat.server.agent.Agent;
import com.tencent.supersonic.chat.server.executor.ChatQueryExecutor;
import com.tencent.supersonic.chat.server.executor.cross.CrossDataSetFederationExecutor;
import com.tencent.supersonic.chat.server.parser.ChatQueryParser;
import com.tencent.supersonic.chat.server.parser.NL2SQLParser;
import com.tencent.supersonic.chat.server.parser.RequirementOutcomeResolver;
import com.tencent.supersonic.chat.server.persistence.dataobject.ChatDO;
import com.tencent.supersonic.chat.server.persistence.dataobject.ChatQueryDO;
import com.tencent.supersonic.chat.server.persistence.dataobject.DictDO;
import com.tencent.supersonic.chat.server.pojo.ChatContext;
import com.tencent.supersonic.chat.server.pojo.ExecuteContext;
import com.tencent.supersonic.chat.server.pojo.ParseContext;
import com.tencent.supersonic.chat.server.processor.execute.DataInterpretHelper;
import com.tencent.supersonic.chat.server.processor.execute.DataInterpretProcessor;
import com.tencent.supersonic.chat.server.processor.execute.ExecuteResultProcessor;
import com.tencent.supersonic.chat.server.processor.execute.ExecutionFeedbackCorrector;
import com.tencent.supersonic.chat.server.processor.parse.ParseResultProcessor;
import com.tencent.supersonic.chat.server.service.*;
import com.tencent.supersonic.chat.server.util.AgentPromptProfileResolver;
import com.tencent.supersonic.chat.server.util.ComponentFactory;
import com.tencent.supersonic.chat.server.util.QueryReqConverter;
import com.tencent.supersonic.common.prompt.PromptScopeContext;
import com.tencent.supersonic.common.trace.PipelineTrace;
import com.tencent.supersonic.common.trace.PipelineTraceContext;
import com.tencent.supersonic.common.trace.TraceNode;
import com.tencent.supersonic.common.jsqlparser.FieldExpression;
import com.tencent.supersonic.common.jsqlparser.FieldAndValueAcquireVisitor;
import com.tencent.supersonic.common.jsqlparser.SqlAddHelper;
import com.tencent.supersonic.common.jsqlparser.SqlRemoveHelper;
import com.tencent.supersonic.common.jsqlparser.SqlReplaceHelper;
import com.tencent.supersonic.common.jsqlparser.SqlSelectHelper;
import com.tencent.supersonic.common.jsqlparser.SqlValidHelper;
import com.tencent.supersonic.common.pojo.ChatApp;
import com.tencent.supersonic.common.pojo.ChatModelConfig;
import com.tencent.supersonic.common.pojo.QueryColumn;
import com.tencent.supersonic.common.pojo.User;
import com.tencent.supersonic.common.pojo.exception.InvalidArgumentException;
import com.tencent.supersonic.common.pojo.enums.FilterOperatorEnum;
import com.tencent.supersonic.common.pojo.enums.QueryType;
import com.tencent.supersonic.common.util.DateUtils;
import com.tencent.supersonic.common.util.JsonUtil;
import com.tencent.supersonic.headless.api.pojo.CrossDataSetSynthesisSpec;
import com.tencent.supersonic.headless.api.pojo.DataSetSchema;
import com.tencent.supersonic.headless.api.pojo.SchemaElement;
import com.tencent.supersonic.headless.api.pojo.SchemaElementType;
import com.tencent.supersonic.headless.api.pojo.SemanticParseInfo;
import com.tencent.supersonic.headless.api.pojo.SqlInfo;
import com.tencent.supersonic.headless.api.pojo.SubQuestion;
import com.tencent.supersonic.headless.api.pojo.request.DimensionValueReq;
import com.tencent.supersonic.headless.api.pojo.request.QueryFilter;
import com.tencent.supersonic.headless.api.pojo.request.QueryNLReq;
import com.tencent.supersonic.headless.api.pojo.request.SemanticQueryReq;
import com.tencent.supersonic.headless.api.pojo.response.DatabaseResp;
import com.tencent.supersonic.headless.api.pojo.response.QueryState;
import com.tencent.supersonic.headless.api.pojo.response.ParseResp;
import com.tencent.supersonic.headless.api.pojo.response.SearchResult;
import com.tencent.supersonic.headless.api.pojo.response.SubQuestionGroup;
import com.tencent.supersonic.headless.api.pojo.response.SemanticQueryResp;
import com.tencent.supersonic.headless.api.pojo.response.SemanticTranslateResp;
import com.tencent.supersonic.headless.chat.parser.llm.OnePassSCSqlGenStrategy;
import com.tencent.supersonic.headless.chat.parser.llm.UnitCompletionSqlGenStrategy;
import com.tencent.supersonic.headless.chat.query.QueryManager;
import com.tencent.supersonic.headless.chat.query.SemanticQuery;
import com.tencent.supersonic.headless.chat.query.llm.s2sql.LLMSqlQuery;
import com.tencent.supersonic.headless.server.facade.service.ChatLayerService;
import com.tencent.supersonic.headless.server.facade.service.SemanticLayerService;
import com.tencent.supersonic.headless.server.service.DatabaseService;
import com.tencent.supersonic.headless.server.service.DataSetService;
import com.tencent.supersonic.headless.server.service.ModelService;
import com.tencent.supersonic.headless.server.utils.ModelConfigHelper;
import jakarta.servlet.http.HttpServletResponse;
import lombok.extern.slf4j.Slf4j;
import net.sf.jsqlparser.expression.Expression;
import net.sf.jsqlparser.expression.ExpressionVisitorAdapter;
import net.sf.jsqlparser.expression.LongValue;
import net.sf.jsqlparser.expression.StringValue;
import net.sf.jsqlparser.expression.operators.relational.ComparisonOperator;
import net.sf.jsqlparser.expression.operators.relational.GreaterThanEquals;
import net.sf.jsqlparser.expression.operators.relational.InExpression;
import net.sf.jsqlparser.expression.operators.relational.MinorThanEquals;
import net.sf.jsqlparser.expression.operators.relational.ParenthesedExpressionList;
import net.sf.jsqlparser.schema.Column;
import net.sf.jsqlparser.statement.select.GroupByElement;
import net.sf.jsqlparser.statement.select.PlainSelect;
import net.sf.jsqlparser.statement.select.Select;
import org.apache.commons.beanutils.BeanUtils;
import org.apache.commons.lang3.StringUtils;
import org.apache.commons.lang3.tuple.Pair;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.context.annotation.Lazy;
import org.springframework.stereotype.Service;
import org.springframework.util.CollectionUtils;

import java.lang.reflect.InvocationTargetException;
import java.util.*;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Semaphore;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.stream.Collectors;
import com.tencent.supersonic.common.util.ContextUtils;
import com.tencent.supersonic.headless.chat.parser.ParserConfig;
import com.tencent.supersonic.headless.chat.utils.UnitCompletionHelper;
import com.fasterxml.jackson.core.type.TypeReference;
import org.slf4j.MDC;

@Slf4j
@Service
public class ChatQueryServiceImpl implements ChatQueryService {
    private static final int MAX_DEPENDENCY_DEPTH = 2;
    private static final int MAX_DEPENDENCY_SLOT_LENGTH = 512;
    private static final String REQUIREMENT_COVERAGES_PROPERTY = "requirementCoverages";
    private static final String DECOMPOSITION_UNCERTAIN_PROPERTY = "decompositionUncertain";
    private static final ObjectMapper UNIT_OBJECT_MAPPER = new ObjectMapper();
    private CrossDataSetFederationExecutor crossDataSetFederationExecutor =
            new CrossDataSetFederationExecutor();

    @Autowired
    private ChatManageService chatManageService;
    @Autowired
    private ChatContextService chatContextService;
    @Autowired
    private ChatLayerService chatLayerService;
    @Autowired
    private SemanticLayerService semanticLayerService;
    @Autowired
    @Lazy
    private AgentService agentService;
    @Autowired
    private DictService dictService;

    @Autowired
    private ExportService exportService;
    @Autowired(required = false)
    private AgentPromptProfileResolver agentPromptProfileResolver;
    @Autowired(required = false)
    private DebugTraceService debugTraceService;
    @Autowired(required = false)
    private ExecutionFeedbackCorrector executionFeedbackCorrector;
    @Autowired
    @Qualifier("chatExecutor")
    private ThreadPoolExecutor chatExecutor;

    @Value("${self-config.is-agent}")
    private boolean isAgentEnabled;

    private final List<ChatQueryParser> chatQueryParsers = ComponentFactory.getChatParsers();
    private final List<ChatQueryExecutor> chatQueryExecutors = ComponentFactory.getChatExecutors();
    private final List<ParseResultProcessor> parseResultProcessors =
            ComponentFactory.getParseProcessors();
    private final List<ExecuteResultProcessor> executeResultProcessors =
            ComponentFactory.getExecuteProcessors();

    @Override
    public List<SearchResult> search(ChatParseReq chatParseReq) {
        ParseContext parseContext = buildParseContext(chatParseReq, null);
        Agent agent = parseContext.getAgent();
        if (!agent.enableSearch()) {
            return Lists.newArrayList();
        }
        QueryNLReq queryNLReq = QueryReqConverter.buildQueryNLReq(parseContext);
        return chatLayerService.retrieve(queryNLReq);
    }


    @Override
    public List<SearchResult> searchAllAgent(ChatParseReq chatParseReq) {
        // 1. 获取所有启用的助手
        List<Agent> agents = agentService.getAgents();
        if (CollectionUtils.isEmpty(agents)) {
            return Collections.emptyList();
        }
        // 2. 收集所有启用助手的数据集 ID（取并集）
        Set<Long> allDataSetIds = agents.stream()
                .filter(Objects::nonNull)
                .filter(agent -> Objects.equals(agent.getStatus(), 1)) // 上线
                .filter(Agent::enableSearch)                          // 启用检索
                .map(Agent::getDataSetIds)
                .filter(Objects::nonNull)
                .flatMap(Collection::stream)
                .collect(Collectors.toSet());
        if (CollectionUtils.isEmpty(allDataSetIds)) {
            return Collections.emptyList();
        }
        // 3. 构建单次批量查询请求，只需检索 1 次！
        QueryNLReq queryNLReq = new QueryNLReq();
        queryNLReq.setQueryText(chatParseReq.getQueryText());
        queryNLReq.setDataSetIds(allDataSetIds);
        queryNLReq.setUser(chatParseReq.getUser());
        queryNLReq.setQueryFilters(chatParseReq.getQueryFilters());
        return chatLayerService.retrieve(queryNLReq);
    }


    @Override
    public ChatParseResp parse(ChatParseReq chatParseReq) {
        Agent agent = resolveAgent(chatParseReq.getAgentId(), chatParseReq.getAgentVersion());
        QueryReqConverter.validateRequestDataSetId(chatParseReq, agent, isAgentEnabled);

        Long queryId = chatParseReq.getQueryId();
        if (Objects.isNull(queryId)) {
            queryId = chatManageService.createChatQuery(chatParseReq);
            chatParseReq.setQueryId(queryId);
        }

        ParseContext parseContext =
                buildParseContext(chatParseReq, new ChatParseResp(queryId), agent);
        parseContext.setAgentEnabled(isAgentEnabled);
        boolean openRootTrace = !PipelineTrace.isActive() && isAgentDebugEnabled(agent)
                && !chatParseReq.isDecompositionChild();
        PipelineTraceContext.SessionScope traceScope =
                PipelineTrace.open("PARSE", "问答解析", openRootTrace);
        try (PromptScopeContext.Scope ignored =
                openPromptScope(agent, chatParseReq.getDataSetId())) {
            if (PipelineTrace.isActive()) {
                PipelineTrace.attr("queryText", chatParseReq.getQueryText());
                PipelineTrace.attr("agentId", chatParseReq.getAgentId());
                if (agent != null && agent.getConfigVersion() != null) {
                    PipelineTrace.attr("agentVersion", agent.getConfigVersion());
                }
                if (agent != null && StringUtils.isNotBlank(agent.getPromptProfile())) {
                    PipelineTrace.attr("promptProfile", agent.getPromptProfile());
                }
            }
            for (ChatQueryParser parser : chatQueryParsers) {
                if (parseContext.isParsingCompleted()) {
                    break;
                }
                PipelineTrace.runSpi("PARSING", parser,
                        () -> parser.accept(parseContext), () -> parser.parse(parseContext));
            }

            for (ParseResultProcessor processor : parseResultProcessors) {
                PipelineTrace.runSpi("POST_PROCESS", processor,
                        () -> processor.accept(parseContext), () -> processor.process(parseContext));
            }
            ChatParseResp resp = parseContext.getResponse();
            attachRequirementCoverages(resp);
            if (resp != null && resp.getState() == ParseResp.ParseState.FAILED) {
                String originalError = resp.getErrorMsg();
                List<RequirementOutcome> parseOutcomes =
                        RequirementOutcomeResolver.fromCoverages(
                                resp.getRequirementCoverages(), originalError);
                String failureWithOriginal = RequirementOutcomeResolver
                        .failureMessagePreservingOriginal(parseOutcomes, originalError);
                if (StringUtils.isNotBlank(failureWithOriginal)) {
                    resp.setErrorMsg(failureWithOriginal);
                    if (PipelineTrace.isActive()) {
                        traceRequirementOutcomes(parseOutcomes);
                    }
                }
            }
            if (PipelineTrace.isActive() && resp != null) {
                PipelineTrace.attr("parseState", resp.getState());
                PipelineTrace.attr("bizStatus", resp.getBizStatus());
                PipelineTrace.attr("detectedBizStatus", resp.getDetectedBizStatus());
                PipelineTrace.attr("shortCircuited", resp.isShortCircuit());
                PipelineTrace.attr("selectedParseCount", resp.getSelectedParses().size());
                if (resp.getState() == ParseResp.ParseState.FAILED) {
                    PipelineTrace.status(TraceNode.TraceStatus.FAILED);
                    PipelineTrace.summary(StringUtils.defaultIfBlank(resp.getErrorMsg(), "解析失败"));
                } else if (isShortCircuitParse(resp)) {
                    PipelineTrace.status(TraceNode.TraceStatus.INTERCEPTED);
                    PipelineTrace.summary("前置拦截: " + resp.getBizStatus());
                } else if (!CollectionUtils.isEmpty(resp.getSubQuestionGroups())) {
                    PipelineTrace.summary("拆解为 " + resp.getSubQuestionGroups().size() + " 个子问题");
                } else if (!CollectionUtils.isEmpty(resp.getSelectedParses())) {
                    SemanticParseInfo top = resp.getSelectedParses().get(0);
                    PipelineTrace.summary("解析完成 · 模式=" + top.getQueryMode()
                            + (top.getDataSet() != null ? " · 数据集=" + top.getDataSet().getName() : ""));
                }
            }
        } catch (Throwable t) {
            if (traceScope.isActive()) {
                PipelineTrace.error(t);
                PipelineTrace.summary(StringUtils.defaultIfBlank(
                        t.getMessage(), t.getClass().getSimpleName()));
            }
            throw t;
        } finally {
            if (traceScope.isActive()) {
                TraceNode root = traceScope.finish();
                traceScope.close();
                persistTracePhase(queryId, "PARSE", root);
            } else {
                traceScope.close();
            }
        }

        if (!parseContext.needFeedback()) {
            long totalElapsed = System.currentTimeMillis()
                    - parseContext.getResponse().getParseTimeCost().getParseStartTime();
            long sqlTime = parseContext.getResponse().getParseTimeCost().getSqlTime();
            if (parseContext.getResponse().getParseTimeCost().getParseTime() <= 0) {
                parseContext.getResponse().getParseTimeCost()
                        .setParseTime(Math.max(0L, totalElapsed - sqlTime));
            }
            chatManageService.batchAddParse(chatParseReq, parseContext.getResponse());
            chatManageService.updateParseCostTime(parseContext.getResponse());
        }

        ChatParseResp parseResponse = parseContext.getResponse();
        if (isShortCircuitParse(parseResponse)) {
            persistBlockedResult(chatParseReq, buildBlockedResult(parseResponse));
        }

        return parseResponse;
    }

    @Override
    public QueryResult execute(ChatExecuteReq chatExecuteReq) {
        QueryResult queryResult = new QueryResult();
        ExecuteContext executeContext = buildExecuteContext(chatExecuteReq);
        Long targetDataSetId = executeContext.getParseInfo() == null
                ? null : executeContext.getParseInfo().getDataSetId();
        boolean openRootTrace = !PipelineTrace.isActive()
                && isAgentDebugEnabled(executeContext.getAgent())
                && !chatExecuteReq.isDecompositionChild();
        PipelineTraceContext.SessionScope traceScope =
                PipelineTrace.open("EXECUTE", "查询执行", openRootTrace);
        try (PromptScopeContext.Scope ignored =
                openPromptScope(executeContext.getAgent(), targetDataSetId)) {
            if (PipelineTrace.isActive() && executeContext.getParseInfo() != null) {
                PipelineTrace.attr("queryMode", executeContext.getParseInfo().getQueryMode());
                PipelineTrace.attr("dataSetId", targetDataSetId);
                if (executeContext.getAgent() != null
                        && executeContext.getAgent().getConfigVersion() != null) {
                    PipelineTrace.attr("agentVersion", executeContext.getAgent().getConfigVersion());
                }
            }
            //根据不同的模式，选择不同的执行类
            for (ChatQueryExecutor chatQueryExecutor : chatQueryExecutors) {
                QueryResult execRes = PipelineTrace.callSpi("EXECUTING", chatQueryExecutor,
                        () -> chatQueryExecutor.accept(executeContext),
                        () -> chatQueryExecutor.execute(executeContext));
                if (execRes != null) {
                    queryResult = execRes;
                    break;
                }
            }

            executeContext.setResponse(queryResult);
            if (queryResult != null) {
                List<DataSetSchema> similarDataSets = null;
                if (executeContext.getParseInfo() != null
                        && !CollectionUtils.isEmpty(executeContext.getParseInfo().getSimilarDataSets())) {
                    similarDataSets = executeContext.getParseInfo().getSimilarDataSets();
                } else if (chatExecuteReq.getQueryId() != null) {
                    List<SemanticParseInfo> parseInfos = chatManageService.getParseInfos(chatExecuteReq.getQueryId());
                    if (!CollectionUtils.isEmpty(parseInfos)) {
                        for (SemanticParseInfo p : parseInfos) {
                            if (!CollectionUtils.isEmpty(p.getSimilarDataSets())) {
                                similarDataSets = p.getSimilarDataSets();
                                break;
                            }
                        }
                    }
                }
                if (!CollectionUtils.isEmpty(similarDataSets)) {
                    queryResult.setSimilarDataSets(normalizeSimilarDataSets(similarDataSets));
                }
                if (executeContext.getParseInfo() != null
                        && executeContext.getParseInfo().getProperties() != null) {
                    Object warning = executeContext.getParseInfo().getProperties()
                            .get("decompositionWarning");
                    if (warning instanceof String) {
                        queryResult.setDecompositionWarning((String) warning);
                    }
                }
                final QueryResult activeResult = queryResult;
                final Agent activeAgent = executeContext.getAgent();
                if (executionFeedbackCorrector != null) {
                    PipelineTrace.span("POST_PROCESS", "ExecutionFeedbackCorrector", "PROCESSOR",
                            () -> executionFeedbackCorrector.tryHealPreInterpret(executeContext));
                }
                PipelineTrace.span("POST_PROCESS", "UnitCompletion", "PROCESSOR",
                        () -> completeQueryColumnUnits(activeResult, activeAgent));
                for (ExecuteResultProcessor processor : executeResultProcessors) {
                    PipelineTrace.runSpi("POST_PROCESS", processor,
                            () -> processor.accept(executeContext),
                            () -> processor.process(executeContext));
                }
                populateRequirementOutcomes(queryResult, executeContext.getParseInfo());
                if (PipelineTrace.isActive()) {
                    PipelineTrace.attr("queryState", queryResult.getQueryState());
                    int rowCount = queryResult.getQueryResults() == null
                            ? 0 : queryResult.getQueryResults().size();
                    PipelineTrace.attr("rowCount", rowCount);
                    boolean execFailed = queryResult.getQueryState() != QueryState.SUCCESS
                            || StringUtils.isNotBlank(queryResult.getErrorMsg());
                    if (execFailed) {
                        PipelineTrace.status(TraceNode.TraceStatus.FAILED);
                        PipelineTrace.summary(StringUtils.defaultIfBlank(
                                queryResult.getErrorMsg(), "执行失败"));
                    } else {
                        PipelineTrace.summary("执行完成 · 返回 " + rowCount + " 行");
                    }
                }
                try {
                    saveQueryResult(chatExecuteReq, queryResult);
                } finally {
                    DataInterpretProcessor.markQuerySaved(chatExecuteReq.getQueryId());
                }
            }
        } catch (Throwable t) {
            if (traceScope.isActive()) {
                PipelineTrace.error(t);
                PipelineTrace.summary(StringUtils.defaultIfBlank(
                        t.getMessage(), t.getClass().getSimpleName()));
            }
            throw t;
        } finally {
            if (traceScope.isActive()) {
                TraceNode root = traceScope.finish();
                traceScope.close();
                persistTracePhase(chatExecuteReq.getQueryId(), "EXECUTE", root);
            } else {
                traceScope.close();
            }
        }
        return queryResult;
    }

    private void attachRequirementCoverages(ChatParseResp parseResponse) {
        if (parseResponse == null
                || CollectionUtils.isEmpty(parseResponse.getRequirementCoverages())
                || CollectionUtils.isEmpty(parseResponse.getSelectedParses())) {
            return;
        }
        String serialized = JSON.toJSONString(parseResponse.getRequirementCoverages());
        for (SemanticParseInfo parseInfo : parseResponse.getSelectedParses()) {
            if (parseInfo == null) {
                continue;
            }
            if (parseInfo.getProperties() == null) {
                parseInfo.setProperties(new HashMap<>());
            }
            parseInfo.getProperties().put(REQUIREMENT_COVERAGES_PROPERTY, serialized);
            parseInfo.getProperties().put(DECOMPOSITION_UNCERTAIN_PROPERTY,
                    parseResponse.isDecompositionUncertain());
        }
    }

    private void populateRequirementOutcomes(QueryResult queryResult,
            SemanticParseInfo parseInfo) {
        if (queryResult == null || parseInfo == null || parseInfo.getProperties() == null) {
            return;
        }
        Object rawCoverages = parseInfo.getProperties().get(REQUIREMENT_COVERAGES_PROPERTY);
        if (rawCoverages == null) {
            return;
        }
        try {
            List<IntentDecision.RequirementCoverage> coverages =
                    JSON.parseArray(String.valueOf(rawCoverages),
                            IntentDecision.RequirementCoverage.class);
            if (CollectionUtils.isEmpty(coverages)) {
                return;
            }
            boolean complete = !Boolean.TRUE.equals(
                    parseInfo.getProperties().get(DECOMPOSITION_UNCERTAIN_PROPERTY));
            applyRequirementOutcomes(queryResult, coverages, false, complete);
        } catch (RuntimeException e) {
            log.warn("Ignoring unreadable persisted requirement coverages for parseId={}",
                    parseInfo.getId(), e);
        }
    }

    private PromptScopeContext.Scope openPromptScope(Agent agent, Long targetDataSetId) {
        if (agentPromptProfileResolver != null) {
            return agentPromptProfileResolver.openScope(agent, targetDataSetId);
        }
        String configured = agent == null ? null : agent.getPromptProfile();
        return PromptScopeContext.open(configured,
                PromptScopeContext.AUTO_PROFILE.equalsIgnoreCase(StringUtils.trimToEmpty(configured)));
    }

    public void completeQueryColumnUnits(QueryResult queryResult, Agent agent) {
        if (queryResult == null || CollectionUtils.isEmpty(queryResult.getQueryColumns())) {
            PipelineTrace.status(TraceNode.TraceStatus.SKIPPED);
            PipelineTrace.summary("无返回列，跳过单位补全");
            return;
        }
        List<Map<String, Object>> resultList = queryResult.getQueryColumns().stream()
                .map(bean -> UNIT_OBJECT_MAPPER.convertValue(bean,
                        new TypeReference<Map<String, Object>>() {}))
                .collect(Collectors.toList());
        if (!UnitCompletionHelper.hasFieldsNeedUnitCompletion(resultList)) {
            PipelineTrace.status(TraceNode.TraceStatus.SKIPPED);
            PipelineTrace.summary("无缺失单位的数值列，跳过");
            return;
        }
        ChatApp unitApp = resolveUnitCompletionApp(agent);
        List<Map<String, Object>> completedFields =
                UnitCompletionHelper.completeFieldUnits(resultList, unitApp);
        if (CollectionUtils.isEmpty(completedFields)) {
            return;
        }
        List<QueryColumn> beanList = completedFields.stream()
                .map(map -> UNIT_OBJECT_MAPPER.convertValue(map, QueryColumn.class))
                .collect(Collectors.toList());
        queryResult.setQueryColumns(beanList);
    }

    static ChatApp resolveUnitCompletionApp(Agent agent) {
        if (agent == null || agent.getChatAppConfig() == null) {
            return null;
        }
        ChatApp configured = agent.getChatAppConfig()
                .get(UnitCompletionSqlGenStrategy.UNIT_COMPLETION_APP_KEY);
        if (configured == null) {
            return null;
        }
        if (!configured.isEnable() || configured.getChatModelConfig() != null
                || configured.getChatModelId() == null) {
            return configured;
        }
        ChatApp hydrated = new ChatApp();
        org.springframework.beans.BeanUtils.copyProperties(configured, hydrated);
        try {
            ChatModelConfig resolvedConfig = ModelConfigHelper.getChatModelConfig(hydrated);
            hydrated.setChatModelConfig(resolvedConfig);
        } catch (Exception e) {
            log.warn("Failed to resolve ChatModelConfig for UNIT_COMPLETION_PARSER (modelId={})",
                    configured.getChatModelId(), e);
        }
        return hydrated;
    }

    List<DataSetSchema> normalizeSimilarDataSets(List<DataSetSchema> schemas) {
        List<DataSetSchema> normalized = new ArrayList<>();
        for (DataSetSchema schema : schemas) {
            if (schema == null) {
                continue;
            }
            DataSetSchema copy = new DataSetSchema();
            SchemaElement dataSet = schema.getDataSet();
            Long dataSetId = dataSet == null ? null
                    : dataSet.getDataSetId() != null ? dataSet.getDataSetId() : dataSet.getId();
            String dataSetName = dataSet == null ? null
                    : dataSet.getDataSetName() != null ? dataSet.getDataSetName() : dataSet.getName();
            copy.setDataSet(dataSet == null ? null
                    : normalizeSimilarElement(dataSet, dataSetId, dataSetName,
                            SchemaElementType.DATASET));
            copy.setMetrics(normalizeSimilarElements(schema.getMetrics(), dataSetId, dataSetName,
                    SchemaElementType.METRIC));
            copy.setDimensions(normalizeSimilarElements(schema.getDimensions(), dataSetId,
                    dataSetName, SchemaElementType.DIMENSION));
            normalized.add(copy);
        }
        return normalized;
    }

    private Set<SchemaElement> normalizeSimilarElements(Set<SchemaElement> elements, Long dataSetId,
            String dataSetName, SchemaElementType defaultType) {
        if (CollectionUtils.isEmpty(elements)) {
            return new LinkedHashSet<>();
        }
        return elements.stream().filter(Objects::nonNull)
                .map(element -> normalizeSimilarElement(element, dataSetId, dataSetName, defaultType))
                .collect(Collectors.toCollection(LinkedHashSet::new));
    }

    private SchemaElement normalizeSimilarElement(SchemaElement element, Long dataSetId,
            String dataSetName, SchemaElementType defaultType) {
        SchemaElement copy = new SchemaElement();
        copy.setDataSetId(element.getDataSetId() != null ? element.getDataSetId() : dataSetId);
        copy.setDataSetName(element.getDataSetName() != null ? element.getDataSetName() : dataSetName);
        copy.setId(element.getId());
        copy.setName(element.getName());
        copy.setBizName(element.getBizName());
        copy.setDescription(element.getDescription());
        copy.setType(element.getType() != null ? element.getType() : defaultType);
        if (defaultType != SchemaElementType.DATASET) {
            copy.setAlias(element.getAlias());
            copy.setSchemaValueMaps(element.getSchemaValueMaps());
            copy.setUnit(element.getUnit());
        }
        return copy;
    }

    @Override
    public QueryResult getTextSummary(ChatExecuteReq chatExecuteReq) {
        DataInterpretHelper.StreamingSnapshot snapshot =
                DataInterpretProcessor.getStreamingSnapshot(chatExecuteReq.getQueryId());
        if (snapshot != null) {
            QueryResult res = new QueryResult();
            res.setQueryId(chatExecuteReq.getQueryId());
            res.setTextSummary(snapshot.getTextSummary());
            res.setInterpretStatus(snapshot.getInterpretStatus());
            res.setInterpretRelevance(snapshot.getInterpretRelevance());
            res.setInterpretWarning(snapshot.getInterpretWarning());
            res.setInterpretStreaming(snapshot.isInProgress());
            return res;
        }
        ChatQueryDO chatQueryDo = chatManageService.getChatQueryDO(chatExecuteReq.getQueryId());
        if (chatQueryDo == null || StringUtils.isBlank(chatQueryDo.getQueryResult())) {
            QueryResult empty = new QueryResult();
            empty.setQueryId(chatExecuteReq.getQueryId());
            empty.setInterpretStreaming(false);
            return empty;
        }
        QueryResult res = JSON.parseObject(chatQueryDo.getQueryResult(), QueryResult.class);
        if (res != null && res.getInterpretStreaming() == null) {
            res.setInterpretStreaming(false);
        }
        return res;
    }

    @Override
    public QueryResult parseAndExecute(ChatParseReq chatParseReq) {
        return parseAndExecute(chatParseReq, 0);
    }

    @Override
    public QueryResult executeDecomposed(ChatParseReq request) {
        ChatQueryDO storedQuery = request.getQueryId() == null
                ? null : chatManageService.getChatQueryDO(request.getQueryId());
        if (storedQuery == null || request.getUser() == null
                || !Objects.equals(storedQuery.getUserName(), request.getUser().getName())
                || !Objects.equals(storedQuery.getChatId(), request.getChatId() == null
                        ? null : request.getChatId().longValue())
                || !Objects.equals(storedQuery.getAgentId(), request.getAgentId())
                || !Objects.equals(storedQuery.getQueryText(), request.getQueryText())) {
            throw new InvalidArgumentException("Invalid decomposed query request");
        }

        List<SemanticParseInfo> parseInfos =
                chatManageService.getParseInfos(request.getQueryId());
        Object summaryValue = parseInfos.stream().map(SemanticParseInfo::getProperties)
                .filter(Objects::nonNull).map(properties -> properties.get("subQuestionGroups"))
                .filter(Objects::nonNull).findFirst().orElse(null);
        if (summaryValue == null) {
            throw new InvalidArgumentException("No decomposition data for query");
        }

        List<SubQuestionGroup> groups;
        try {
            groups = JSON.parseArray(JSON.toJSONString(summaryValue), SubQuestionGroup.class);
        } catch (RuntimeException e) {
            log.warn("Stored subquestion group metadata is invalid", e);
            throw new InvalidArgumentException("Invalid decomposition metadata");
        }
        if (CollectionUtils.isEmpty(groups)) {
            throw new InvalidArgumentException("No decomposition groups for query");
        }

        Map<Integer, List<SemanticParseInfo>> parsesBySubQuestion = new HashMap<>();
        for (SemanticParseInfo parseInfo : parseInfos) {
            if (parseInfo.getProperties() == null) {
                continue;
            }
            Object rawSubQuestionId = parseInfo.getProperties().get("subQuestionId");
            Integer subQuestionId = toInteger(rawSubQuestionId);
            if (subQuestionId != null) {
                parsesBySubQuestion.computeIfAbsent(subQuestionId, ignored -> new ArrayList<>())
                        .add(parseInfo);
            } else if (rawSubQuestionId != null) {
                log.warn("Ignoring invalid persisted subQuestionId for queryId={}: {}",
                        request.getQueryId(), rawSubQuestionId);
            }
        }
        for (SubQuestionGroup group : groups) {
            if (group.getStatus() != SubQuestionGroup.GroupStatus.SUCCEEDED) {
                continue;
            }
            List<SemanticParseInfo> candidates =
                    parsesBySubQuestion.get(group.getSubQuestionId());
            if (CollectionUtils.isEmpty(candidates)) {
                group.setStatus(SubQuestionGroup.GroupStatus.FAILED);
                group.setErrorMsg("Stored parse candidates are unavailable");
                continue;
            }
            candidates.sort(new SemanticParseInfo.SemanticParseComparator());
            group.setCandidateParses(candidates);
        }

        ChatParseResp parseResponse = new ChatParseResp(request.getQueryId());
        parseResponse.setSelectedParses(parseInfos);
        parseResponse.setSubQuestionGroups(groups);
        parseInfos.stream().map(SemanticParseInfo::getProperties).filter(Objects::nonNull)
                .filter(properties -> Boolean.TRUE.equals(properties.get("decompositionUncertain")))
                .findFirst().ifPresent(properties -> parseResponse.setDecompositionUncertain(true));
        parseInfos.stream().map(SemanticParseInfo::getProperties).filter(Objects::nonNull)
                .map(properties -> properties.get("decompositionWarning"))
                .filter(String.class::isInstance)
                .map(String.class::cast)
                .filter(StringUtils::isNotBlank)
                .findFirst().ifPresent(parseResponse::setDecompositionWarning);
        parseInfos.stream().map(SemanticParseInfo::getProperties).filter(Objects::nonNull)
                .map(properties -> properties.get("bizStatus"))
                .filter(String.class::isInstance)
                .map(String.class::cast)
                .filter(StringUtils::isNotBlank)
                .findFirst().ifPresent(status -> {
                    try {
                        parseResponse.setBizStatus(IntentDecision.BizStatus.valueOf(status));
                    } catch (IllegalArgumentException ignored) {
                        log.warn("Ignoring unrecognized persisted bizStatus for queryId={}: {}",
                                request.getQueryId(), status);
                    }
                });
        parseInfos.stream().map(SemanticParseInfo::getProperties).filter(Objects::nonNull)
                .map(properties -> properties.get("crossDataSetSynthesisSpec"))
                .filter(Objects::nonNull)
                .findFirst().ifPresent(rawSpec -> {
                    try {
                        CrossDataSetSynthesisSpec restored = JSON.parseObject(
                                JSON.toJSONString(rawSpec), CrossDataSetSynthesisSpec.class);
                        if (restored != null && restored.isEnabled()) {
                            parseResponse.setCrossDataSetSynthesisSpec(restored);
                        }
                    } catch (RuntimeException e) {
                        log.warn("Ignoring invalid persisted crossDataSetSynthesisSpec for queryId={}",
                                request.getQueryId(), e);
                    }
                });
        return executeSubQuestionGroupsWithTrace(request, parseResponse, 0);
    }

    private QueryResult executeSubQuestionGroupsWithTrace(ChatParseReq request,
            ChatParseResp parseResponse, int dependencyDepth) {
        Agent agent = resolveAgent(request.getAgentId(), request.getAgentVersion());
        boolean openRootTrace = !PipelineTrace.isActive()
                && isAgentDebugEnabled(agent)
                && !request.isDecompositionChild()
                && dependencyDepth == 0;
        PipelineTraceContext.SessionScope traceScope =
                PipelineTrace.open("EXECUTE_DECOMPOSED", "多数据集拆解执行", openRootTrace);
        try {
            QueryResult decomposed = executeSubQuestionGroups(request, parseResponse, dependencyDepth);
            if (PipelineTrace.isActive()) {
                if (decomposed == null) {
                    PipelineTrace.status(TraceNode.TraceStatus.FAILED);
                    PipelineTrace.summary("拆解执行无可用子问题结果");
                } else {
                    PipelineTrace.attr("decompositionStatus", decomposed.getDecompositionStatus());
                    if (decomposed.getOverallStatus() != null) {
                        PipelineTrace.attr("overallStatus", decomposed.getOverallStatus().name());
                    }
                    traceRequirementOutcomes(decomposed.getRequirementOutcomes());
                    if (decomposed.getQueryState() != QueryState.SUCCESS
                            && !"SUCCEEDED".equals(decomposed.getDecompositionStatus())) {
                        PipelineTrace.status(TraceNode.TraceStatus.FAILED);
                    }
                    PipelineTrace.summary("拆解执行完成 · 状态=" + decomposed.getDecompositionStatus());
                }
            }
            return decomposed;
        } catch (Throwable t) {
            if (traceScope.isActive()) {
                PipelineTrace.error(t);
                PipelineTrace.summary(StringUtils.defaultIfBlank(
                        t.getMessage(), t.getClass().getSimpleName()));
            }
            throw t;
        } finally {
            if (traceScope.isActive()) {
                TraceNode root = traceScope.finish();
                traceScope.close();
                persistTracePhase(parseResponse.getQueryId() != null
                        ? parseResponse.getQueryId() : request.getQueryId(),
                        "EXECUTE_DECOMPOSED", root);
            } else {
                traceScope.close();
            }
        }
    }

    boolean isAgentDebugEnabled(Agent agent) {
        return agent != null && agent.isDebugEnabled();
    }

    /**
     * Records requirement-level outcome classification in the pipeline trace. Technical routing
     * reasons stay in failureCode while the user-facing message stays on the result/UI.
     */
    private void traceRequirementOutcomes(List<RequirementOutcome> outcomes) {
        if (!PipelineTrace.isActive() || CollectionUtils.isEmpty(outcomes)) {
            return;
        }
        long answered = outcomes.stream()
                .filter(outcome -> outcome.getState() == RequirementOutcome.State.ANSWERED)
                .count();
        PipelineTrace.attr("requirementOutcomeCount", outcomes.size());
        PipelineTrace.attr("answeredRequirementCount", answered);
        PipelineTrace.attr("unansweredRequirementCount", outcomes.size() - answered);
        PipelineTrace.attr("requirementOutcomeStates", outcomes.stream()
                .map(outcome -> "#" + outcome.getRequirementId() + "=" + outcome.getState()
                        + (StringUtils.isBlank(outcome.getFailureCode())
                                ? "" : "(" + outcome.getFailureCode() + ")"))
                .collect(Collectors.joining(", ")));
        PipelineTrace.attr("unfinishedRequirementDetails", outcomes.stream()
                .filter(outcome -> outcome.getState() != RequirementOutcome.State.ANSWERED)
                .map(outcome -> "#" + outcome.getRequirementId() + " " + outcome.getState()
                        + "[" + StringUtils.defaultString(outcome.getFailureCode()) + "] "
                        + StringUtils.defaultString(outcome.getMessage()))
                .collect(Collectors.joining("; ")));
    }

    private void persistTracePhase(Long queryId, String phase, TraceNode root) {
        if (debugTraceService != null && queryId != null && root != null) {
            debugTraceService.savePhase(queryId, phase, root);
        }
    }

    private QueryResult parseAndExecute(ChatParseReq chatParseReq, int dependencyDepth) {
        ChatParseResp parseResp = parse(chatParseReq);
        // INTENT_ANALYSIS 业务拒答或主动语义歧义澄清：直接返回简介/追问卡片，不走 SQL 执行
        IntentDecision.BizStatus bizStatus = parseResp.getBizStatus();
        if (isShortCircuitParse(parseResp)) {
            QueryResult blocked = buildBlockedResult(parseResp);
            log.info("chatId:{}, agentId:{}, queryText:{}, planner short-circuited with {}",
                    chatParseReq.getChatId(), chatParseReq.getAgentId(),
                    chatParseReq.getQueryText(), bizStatus);
            return blocked;
        }
        if (CollectionUtils.isEmpty(parseResp.getSelectedParses())) {
            boolean parseFailed = "FAILED".equals(parseResp.getDecompositionStatus())
                    || parseResp.getState() == ParseResp.ParseState.FAILED;
            QueryResult emptyOrFailed = new QueryResult();
            emptyOrFailed.setQueryId(parseResp.getQueryId());
            emptyOrFailed.setQueryState(parseFailed ? QueryState.INVALID : QueryState.EMPTY);
            emptyOrFailed.setDecompositionStatus(parseResp.getDecompositionStatus());
            emptyOrFailed.setBizStatus(parseResp.getBizStatus());
            emptyOrFailed.setDecompositionWarning(parseResp.getDecompositionWarning());
            String originalError = parseResp.getErrorMsg();
            List<RequirementOutcome> parseOutcomes =
                    RequirementOutcomeResolver.fromCoverages(parseResp.getRequirementCoverages(),
                            parseFailed ? originalError : null);
            emptyOrFailed.setRequirementOutcomes(parseOutcomes);
            emptyOrFailed.setOverallStatus(QueryOverallStatus.FAILED);
            emptyOrFailed.setErrorMsg(StringUtils.defaultIfBlank(
                    RequirementOutcomeResolver.failureMessagePreservingOriginal(
                            parseOutcomes, originalError),
                    parseFailed ? "语义解析失败，请稍后重试。" : "未找到匹配的查询候选。"));
            if (!parseFailed) {
                log.info("chatId:{}, agentId:{}, queryText:{}, parse completed with no selectedParses (state={})",
                        chatParseReq.getChatId(), chatParseReq.getAgentId(),
                        chatParseReq.getQueryText(), parseResp.getState());
            }
            return emptyOrFailed;
        }
        if (!CollectionUtils.isEmpty(parseResp.getSubQuestionGroups())) {
            return executeSubQuestionGroupsWithTrace(chatParseReq, parseResp, dependencyDepth);
        }
        ChatExecuteReq executeReq = new ChatExecuteReq();
        executeReq.setQueryId(parseResp.getQueryId());
        executeReq.setParseId(parseResp.getSelectedParses().get(0).getId());
        executeReq.setQueryText(chatParseReq.getQueryText());
        executeReq.setChatId(chatParseReq.getChatId());
        executeReq.setUser(chatParseReq.getUser() == null
                ? User.getDefaultUser() : chatParseReq.getUser());
        executeReq.setAgentId(chatParseReq.getAgentId());
        executeReq.setAgentVersion(chatParseReq.getAgentVersion());
        executeReq.setSaveAnswer(chatParseReq.isSaveAnswer());
        executeReq.setDecompositionChild(chatParseReq.isDecompositionChild());
        boolean hasPendingDependencies =
                !CollectionUtils.isEmpty(chatParseReq.getPendingSubQuestions());
        QueryResult result = execute(executeReq);
        if (result != null && QueryState.SUCCESS.equals(result.getQueryState())
                && hasPendingDependencies) {
            Agent agent = resolveAgent(chatParseReq.getAgentId(), chatParseReq.getAgentVersion());
            boolean openDependentTrace = !PipelineTrace.isActive()
                    && isAgentDebugEnabled(agent)
                    && !chatParseReq.isDecompositionChild()
                    && dependencyDepth == 0;
            PipelineTraceContext.SessionScope depScope =
                    PipelineTrace.open("EXECUTE_DEPENDENT", "依赖子问题执行", openDependentTrace);
            List<QueryResult> dependentResults;
            try {
                dependentResults = executePendingSubQuestions(chatParseReq, result, dependencyDepth);
                if (PipelineTrace.isActive()) {
                    PipelineTrace.attr("dependentCount", dependentResults.size());
                    boolean allOk = !dependentResults.isEmpty()
                            && dependentResults.stream().allMatch(this::isResultComplete);
                    if (!allOk) {
                        PipelineTrace.status(TraceNode.TraceStatus.FAILED);
                    }
                    PipelineTrace.summary("依赖子问题执行完成 · 共 " + dependentResults.size() + " 条");
                }
            } catch (Throwable t) {
                if (depScope.isActive()) {
                    PipelineTrace.error(t);
                    PipelineTrace.summary(StringUtils.defaultIfBlank(
                            t.getMessage(), t.getClass().getSimpleName()));
                }
                throw t;
            } finally {
                if (depScope.isActive()) {
                    TraceNode root = depScope.finish();
                    depScope.close();
                    persistTracePhase(parseResp.getQueryId() != null
                            ? parseResp.getQueryId() : chatParseReq.getQueryId(),
                            "EXECUTE_DEPENDENT", root);
                } else {
                    depScope.close();
                }
            }
            result.setRelatedResults(dependentResults);
            if (dependentResults.isEmpty()) {
                result.setDecompositionStatus("PARTIAL");
                log.warn("Dependent subquestion metadata was not available after parsing");
                result.setErrorMsg("Dependent subquestion metadata was not available");
            } else {
                result.setDecompositionStatus(dependentResults.stream()
                        .allMatch(this::isResultComplete) ? "SUCCEEDED" : "PARTIAL");
            }
        }
        if (result != null) {
            boolean complete = !hasPendingDependencies
                    || "SUCCEEDED".equals(result.getDecompositionStatus());
            applyRequirementOutcomes(result, parseResp.getRequirementCoverages(),
                    !complete, complete);
        }
        return result;
    }

    private void applyRequirementOutcomes(QueryResult result,
            List<IntentDecision.RequirementCoverage> coverages, boolean dependencyIncomplete,
            boolean complete) {
        List<RequirementOutcome> outcomes =
                RequirementOutcomeResolver.fromCoverages(coverages);
        if (outcomes.size() > 1 && result.getQueryState() == QueryState.SUCCESS) {
            // One successful SQL result is not evidence that several atomic requirements were
            // each covered. Keep the transport result but do not claim any per-requirement answer.
            for (RequirementOutcome outcome : outcomes) {
                if ("NOT_EXECUTED".equals(outcome.getFailureCode())) {
                    outcome.setState(RequirementOutcome.State.UNQUERIED);
                    outcome.setFailureCode("UNVERIFIED_SINGLE_QUERY");
                    outcome.setMessage("多个需求由同一条查询合并处理，当前无法逐项确认该需求是否被完整回答。"
                            + "请核对结果，或将问题拆开后分别查询。");
                }
            }
        } else {
            RequirementOutcomeResolver.applySingleResult(outcomes, result);
        }
        if (dependencyIncomplete) {
            for (RequirementOutcome outcome : outcomes) {
                if (outcome.getState() == RequirementOutcome.State.ANSWERED
                        || "UNVERIFIED_SINGLE_QUERY".equals(outcome.getFailureCode())) {
                    outcome.setState(RequirementOutcome.State.FAILED);
                    outcome.setFailureCode("DEPENDENCY_FAILED");
                    outcome.setMessage("该需求的依赖子查询未完成，当前结果不完整。请先解决依赖问题。");
                }
            }
        }
        result.setRequirementOutcomes(outcomes);
        result.setOverallStatus(RequirementOutcomeResolver.overallStatus(
                outcomes, result, complete));
        if (result.getOverallStatus() != QueryOverallStatus.SUCCESS) {
            result.setDecompositionWarning(StringUtils.firstNonBlank(
                    RequirementOutcomeResolver.incompleteWarning(outcomes),
                    result.getDecompositionWarning()));
        }
    }

    private boolean isActiveClarification(ChatParseResp parseResp) {
        return parseResp != null
                && parseResp.getBizStatus() == IntentDecision.BizStatus.NEED_CLARIFICATION
                && parseResp.getClarification() != null
                && StringUtils.isNotBlank(parseResp.getClarification().getQuestion());
    }

    private boolean isShortCircuitParse(ChatParseResp parseResp) {
        return parseResp != null && parseResp.isShortCircuit();
    }

    private QueryResult buildBlockedResult(ChatParseResp parseResp) {
        QueryResult blocked = new QueryResult();
        blocked.setQueryId(parseResp.getQueryId());
        blocked.setQueryState(QueryState.INVALID);
        List<RequirementOutcome> outcomes =
                RequirementOutcomeResolver.fromCoverages(parseResp.getRequirementCoverages());
        blocked.setRequirementOutcomes(outcomes);
        blocked.setOverallStatus(isActiveClarification(parseResp)
                ? QueryOverallStatus.NEED_CLARIFICATION : QueryOverallStatus.FAILED);
        blocked.setBizStatus(parseResp.getBizStatus());
        blocked.setAgentIntro(parseResp.getAgentIntro());
        blocked.setDataScopeIntro(parseResp.getDataScopeIntro());
        blocked.setClarification(parseResp.getClarification());
        blocked.setDecompositionWarning(parseResp.getDecompositionWarning());
        if (isActiveClarification(parseResp)) {
            blocked.setTextResult(parseResp.getClarification().getQuestion());
        } else if (parseResp.getBizStatus() == IntentDecision.BizStatus.NON_DATA_QUERY) {
            blocked.setTextResult(StringUtils.firstNonBlank(
                    parseResp.getAgentIntro(),
                    parseResp.getErrorMsg(),
                    "当前问题不属于数据查询范围，请输入您想查询的数据问题。"));
        }
        if (parseResp.getBizStatus() == IntentDecision.BizStatus.OUT_OF_SCOPE
                && StringUtils.isNotBlank(parseResp.getErrorMsg())) {
            blocked.setErrorMsg(parseResp.getErrorMsg());
        }
        return blocked;
    }

    /**
     * 将业务拒答结果保存到问答历史，供重新加载时展示。拆解子问题或缺少查询标识时不保存；
     * 保存失败时记录警告，不影响返回拒答结果。
     *
     * @param chatParseReq 问答解析请求
     * @param blocked 包含业务状态和简介的拒答结果
     */
    private void persistBlockedResult(ChatParseReq chatParseReq, QueryResult blocked) {
        if (chatParseReq.isDecompositionChild() || blocked.getQueryId() == null) {
            return;
        }
        ChatExecuteReq saveReq = new ChatExecuteReq();
        saveReq.setQueryId(blocked.getQueryId());
        saveReq.setParseId(1);
        saveReq.setQueryText(chatParseReq.getQueryText());
        saveReq.setChatId(chatParseReq.getChatId());
        saveReq.setAgentId(chatParseReq.getAgentId());
        saveReq.setUser(chatParseReq.getUser() == null
                ? User.getDefaultUser() : chatParseReq.getUser());
        saveReq.setSaveAnswer(chatParseReq.isSaveAnswer());
        saveReq.setDecompositionChild(false);
        try {
            saveQueryResult(saveReq, blocked);
            log.info("chatId:{}, agentId:{}, queryText:{}, blocked result persisted, bizStatus:{}",
                    chatParseReq.getChatId(), chatParseReq.getAgentId(),
                    chatParseReq.getQueryText(), blocked.getBizStatus());
        } catch (Exception e) {
            log.warn("chatId:{}, queryText:{}, persist blocked result failed",
                    chatParseReq.getChatId(), chatParseReq.getQueryText(), e);
        }
    }

    private QueryResult executeSubQuestionGroups(ChatParseReq chatParseReq,
            ChatParseResp parseResp, int dependencyDepth) {
        List<CompletableFuture<QueryResult>> futures = new ArrayList<>();
        List<QueryResult> branchResults = new ArrayList<>();
        List<SubQuestionGroup> groups = parseResp.getSubQuestionGroups();
        CrossDataSetSynthesisSpec synthesisSpec = parseResp.getCrossDataSetSynthesisSpec();
        boolean synthesisActive = synthesisSpec != null && synthesisSpec.isEnabled()
                && !CollectionUtils.isEmpty(synthesisSpec.getTables())
                && synthesisSpec.getTables().size() >= 2;
        Map<String, String> callerMdc = MDC.getCopyOfContextMap();
        int maxConcurrency = resolveSubQuestionMaxConcurrency();
        Semaphore concurrencyLimiter = maxConcurrency > 1 ? new Semaphore(maxConcurrency) : null;
        for (SubQuestionGroup group : groups) {
            if (group.getStatus() != SubQuestionGroup.GroupStatus.SUCCEEDED
                    || CollectionUtils.isEmpty(group.getCandidateParses())) {
                continue;
            }
            SemanticParseInfo parseInfo = group.getCandidateParses().get(0);
            boolean skipChildInterpret = synthesisActive
                    && CrossDataSetSynthesisSpec.ROLE_FETCH.equalsIgnoreCase(group.getRole());
            if (maxConcurrency <= 1) {
                try {
                    branchResults.add(executeSubQuestion(chatParseReq, parseResp.getQueryId(),
                            group, parseInfo, dependencyDepth, skipChildInterpret));
                } catch (Exception e) {
                    log.warn("Subquestion {} processing failed", group.getSubQuestionId(), e);
                    branchResults.add(
                            failedSubQuestionResult(group, "Subquestion processing failed"));
                }
                continue;
            }
            try {
                futures.add(CompletableFuture.supplyAsync(
                        PipelineTrace.wrap(PromptScopeContext.wrap(() -> {
                    Map<String, String> previousMdc = MDC.getCopyOfContextMap();
                    if (callerMdc != null) {
                        MDC.setContextMap(callerMdc);
                    } else {
                        MDC.clear();
                    }
                    boolean acquired = false;
                    try {
                        if (concurrencyLimiter != null) {
                            concurrencyLimiter.acquire();
                            acquired = true;
                        }
                        return executeSubQuestion(chatParseReq, parseResp.getQueryId(), group,
                                parseInfo, dependencyDepth, skipChildInterpret);
                    } catch (InterruptedException e) {
                        Thread.currentThread().interrupt();
                        log.warn("Subquestion {} interrupted while waiting for concurrency slot",
                                group.getSubQuestionId(), e);
                        return failedSubQuestionResult(group, "Subquestion processing interrupted");
                    } catch (Exception e) {
                        log.warn("Subquestion {} processing failed", group.getSubQuestionId(), e);
                        return failedSubQuestionResult(group, "Subquestion processing failed");
                    } finally {
                        if (acquired) {
                            concurrencyLimiter.release();
                        }
                        if (previousMdc != null) {
                            MDC.setContextMap(previousMdc);
                        } else {
                            MDC.clear();
                        }
                    }
                })), chatExecutor));
            } catch (RuntimeException e) {
                log.warn("Subquestion {} could not be scheduled", group.getSubQuestionId(), e);
                branchResults.add(
                        failedSubQuestionResult(group, "Subquestion could not be scheduled"));
            }
        }

        branchResults.addAll(futures.stream().map(CompletableFuture::join)
                .collect(Collectors.toList()));
        for (SubQuestionGroup group : groups) {
            if (group.getStatus() == SubQuestionGroup.GroupStatus.SUCCEEDED
                    && !CollectionUtils.isEmpty(group.getCandidateParses())) {
                continue;
            }
            if (group.getStatus() == SubQuestionGroup.GroupStatus.PENDING
                    && hasSubQuestionResult(branchResults, group.getSubQuestionId())) {
                continue;
            }
            QueryResult skipped = new QueryResult();
            skipped.setSubQuestionId(group.getSubQuestionId());
            skipped.setSubQuestionText(group.getRewrittenQuestion());
            skipped.setSubQuestionDataSetId(group.getDataSetId());
            skipped.setDecompositionStatus(group.getStatus().name());
            skipped.setQueryState(group.getStatus() == SubQuestionGroup.GroupStatus.PENDING
                    ? QueryState.EMPTY : QueryState.INVALID);
            skipped.setErrorMsg(group.getErrorMsg());
            branchResults.add(skipped);
        }
        if (CollectionUtils.isEmpty(branchResults)) {
            return null;
        }

        String synthesisFallbackWarning = null;
        if (synthesisActive) {
            QueryResult synthesized = trySynthesizeCrossDataSetResults(
                    chatParseReq, parseResp, synthesisSpec, branchResults);
            if (synthesized != null) {
                List<RequirementOutcome> synthesisOutcomes =
                        RequirementOutcomeResolver.fromGroups(groups, branchResults);
                synthesized.setRequirementOutcomes(synthesisOutcomes);
                synthesized.setOverallStatus(RequirementOutcomeResolver.overallStatus(
                        synthesisOutcomes, synthesized, true));
                ChatExecuteReq saveReq = new ChatExecuteReq();
                saveReq.setQueryId(parseResp.getQueryId());
                saveReq.setParseId(1);
                saveReq.setQueryText(chatParseReq.getQueryText());
                saveReq.setChatId(chatParseReq.getChatId());
                saveReq.setAgentId(chatParseReq.getAgentId());
                saveReq.setUser(chatParseReq.getUser() == null
                        ? User.getDefaultUser() : chatParseReq.getUser());
                saveReq.setSaveAnswer(chatParseReq.isSaveAnswer());
                saveQueryResult(saveReq, synthesized);
                return synthesized;
            }
            synthesisFallbackWarning = "跨数据集联合计算未完成，已为您分别展示各数据集查询结果。";
        }

        QueryResult primary = branchResults.stream()
                .filter(result -> QueryState.SUCCESS.equals(result.getQueryState()))
                .findFirst().orElse(branchResults.get(0));
        boolean complete = synthesisFallbackWarning == null
                && !parseResp.isDecompositionUncertain() && branchResults.stream()
                .allMatch(this::isResultComplete)
                && groups.stream().allMatch(group ->
                        group.getStatus() == SubQuestionGroup.GroupStatus.SUCCEEDED
                                || (group.getStatus() == SubQuestionGroup.GroupStatus.PENDING
                                        && isSubQuestionCompleted(branchResults,
                                                group.getSubQuestionId())));
        List<QueryResult> relatedResults = new ArrayList<>();
        if (!CollectionUtils.isEmpty(primary.getRelatedResults())) {
            relatedResults.addAll(primary.getRelatedResults());
        }
        for (QueryResult result : branchResults) {
            if (result != primary) {
                relatedResults.add(result);
                continue;
            }
            QueryResult primaryRef = new QueryResult();
            org.springframework.beans.BeanUtils.copyProperties(primary, primaryRef);
            relatedResults.add(primaryRef);
        }
        primary.setRelatedResults(relatedResults);
        primary.setDecompositionStatus(complete ? "SUCCEEDED" : "PARTIAL");
        List<RequirementOutcome> outcomes =
                RequirementOutcomeResolver.fromGroups(groups, branchResults);
        String outcomeWarning = RequirementOutcomeResolver.incompleteWarning(outcomes);
        primary.setRequirementOutcomes(outcomes);
        primary.setOverallStatus(RequirementOutcomeResolver.overallStatus(
                outcomes, primary, complete));
        primary.setDecompositionWarning(StringUtils.firstNonBlank(
                synthesisFallbackWarning, outcomeWarning, parseResp.getDecompositionWarning()));
        if (parseResp.getBizStatus() != null) {
            primary.setBizStatus(parseResp.getBizStatus());
        }

        if (dependencyDepth == 0 && chatContextService != null && chatParseReq.getChatId() != null
                && QueryState.SUCCESS.equals(primary.getQueryState())
                && primary.getChatContext() != null) {
            ChatContext chatCtx = chatContextService.getOrCreateContext(chatParseReq.getChatId());
            chatCtx.setParseInfo(primary.getChatContext());
            chatContextService.updateContext(chatCtx);
        }

        ChatExecuteReq saveReq = new ChatExecuteReq();
        saveReq.setQueryId(parseResp.getQueryId());
        saveReq.setParseId(1);
        saveReq.setQueryText(chatParseReq.getQueryText());
        saveReq.setChatId(chatParseReq.getChatId());
        saveReq.setAgentId(chatParseReq.getAgentId());
        saveReq.setUser(chatParseReq.getUser() == null
                ? User.getDefaultUser() : chatParseReq.getUser());
        saveReq.setSaveAnswer(chatParseReq.isSaveAnswer());
        saveQueryResult(saveReq, primary);
        return primary;
    }

    private int resolveSubQuestionMaxConcurrency() {
        try {
            ParserConfig parserConfig = ContextUtils.getBean(ParserConfig.class);
            if (parserConfig != null) {
                String value = parserConfig.getParameterValue(
                        ParserConfig.SUBQUESTION_MAX_CONCURRENCY);
                if (StringUtils.isNotBlank(value)) {
                    int parsed = Integer.parseInt(value.trim());
                    if (parsed > 0) {
                        return parsed;
                    }
                }
            }
        } catch (Exception e) {
            log.debug("ParserConfig unavailable when resolving {}, fallback to default 3",
                    ParserConfig.SUBQUESTION_MAX_CONCURRENCY.getName());
        }
        return 3;
    }

    private QueryResult executeSubQuestion(ChatParseReq chatParseReq, Long queryId,
            SubQuestionGroup group, SemanticParseInfo parseInfo, int dependencyDepth,
            boolean skipDataInterpret) {
        return PipelineTrace.span("EXECUTING", "SubQuestion#" + group.getSubQuestionId(),
                "SUB_QUESTION", () -> {
                    PipelineTrace.attr("subQuestionId", group.getSubQuestionId());
                    PipelineTrace.attr("dataSetId", group.getDataSetId());
                    PipelineTrace.attr("rewrittenQuestion", group.getRewrittenQuestion());
                    QueryResult res = doExecuteSubQuestion(
                            chatParseReq, queryId, group, parseInfo, dependencyDepth,
                            skipDataInterpret);
                    PipelineTrace.attr("decompositionStatus", res.getDecompositionStatus());
                    if (res.getQueryState() != QueryState.SUCCESS) {
                        PipelineTrace.status(TraceNode.TraceStatus.FAILED);
                    }
                    PipelineTrace.summary("子问题#" + group.getSubQuestionId() + ": "
                            + group.getRewrittenQuestion());
                    return res;
                });
    }

    private QueryResult doExecuteSubQuestion(ChatParseReq chatParseReq, Long queryId,
            SubQuestionGroup group, SemanticParseInfo parseInfo, int dependencyDepth,
            boolean skipDataInterpret) {
        QueryResult result;
        try {
            ChatExecuteReq executeReq = new ChatExecuteReq();
            executeReq.setQueryId(queryId);
            executeReq.setParseId(parseInfo.getId());
            executeReq.setQueryText(group.getRewrittenQuestion());
            executeReq.setChatId(chatParseReq.getChatId());
            executeReq.setUser(chatParseReq.getUser() == null
                    ? User.getDefaultUser() : chatParseReq.getUser());
            executeReq.setAgentId(chatParseReq.getAgentId());
            executeReq.setAgentVersion(chatParseReq.getAgentVersion());
            executeReq.setDecompositionChild(true);
            executeReq.setSkipDataInterpret(skipDataInterpret);
            result = execute(executeReq);
            if (result == null) {
                result = new QueryResult();
                result.setQueryState(QueryState.INVALID);
                result.setErrorMsg("Subquestion execution returned no result");
            }
        } catch (Exception e) {
            log.warn("Subquestion {} execution failed", group.getSubQuestionId(), e);
            result = new QueryResult();
            result.setQueryState(QueryState.INVALID);
            result.setErrorMsg("Subquestion execution failed");
        }
        result.setSubQuestionId(group.getSubQuestionId());
        result.setSubQuestionText(group.getRewrittenQuestion());
        result.setSubQuestionDataSetId(group.getDataSetId());
        result.setDecompositionStatus(result.getQueryState() == QueryState.SUCCESS
                ? "SUCCEEDED" : "FAILED");
        if (result.getQueryState() == QueryState.SUCCESS) {
            List<QueryResult> dependentResults =
                    executePendingSubQuestions(chatParseReq, result, dependencyDepth);
            if (!CollectionUtils.isEmpty(dependentResults)) {
                result.setRelatedResults(dependentResults);
                result.setDecompositionStatus(deriveDecompositionStatus(result));
            } else if (hasPendingSubQuestions(result)) {
                log.warn("Dependent subquestion metadata was not available after execution");
                result.setDecompositionStatus("PARTIAL");
                result.setErrorMsg("Dependent subquestion metadata was not available");
            }
        }
        return result;
    }

    private QueryResult failedSubQuestionResult(SubQuestionGroup group, String errorMessage) {
        QueryResult result = new QueryResult();
        result.setQueryState(QueryState.INVALID);
        result.setSubQuestionId(group.getSubQuestionId());
        result.setSubQuestionText(group.getRewrittenQuestion());
        result.setSubQuestionDataSetId(group.getDataSetId());
        result.setDecompositionStatus("FAILED");
        result.setErrorMsg(errorMessage);
        return result;
    }

    private QueryResult trySynthesizeCrossDataSetResults(ChatParseReq chatParseReq,
            ChatParseResp parseResp, CrossDataSetSynthesisSpec spec,
            List<QueryResult> branchResults) {
        return PipelineTrace.span("EXECUTING", "CrossDataSetSynthesis", "RULE", () -> {
            try {
                Map<Integer, QueryResult> bySubId = new LinkedHashMap<>();
                for (QueryResult r : branchResults) {
                    if (r != null && r.getSubQuestionId() != null) {
                        bySubId.put(r.getSubQuestionId(), r);
                    }
                }
                List<CrossDataSetFederationExecutor.FetchTableBundle> bundles = new ArrayList<>();
                for (CrossDataSetSynthesisSpec.FetchTableSpec tableSpec : spec.getTables()) {
                    QueryResult qr = bySubId.get(tableSpec.getSubQuestionId());
                    if (qr == null || qr.getQueryState() != QueryState.SUCCESS) {
                        PipelineTrace.status(TraceNode.TraceStatus.FALLBACK);
                        PipelineTrace.summary("上游 FETCH 子表#" + tableSpec.getSubQuestionId()
                                + " 未成功，降级为并列展示");
                        return null;
                    }
                    SchemaElement joinDim = resolveJoinDimensionSchema(
                            tableSpec.getDataSetId(), tableSpec.getJoinKey());
                    DatabaseResp physicalDb = resolveSingleDatabaseForDataSet(
                            tableSpec.getDataSetId());
                    bundles.add(CrossDataSetFederationExecutor.FetchTableBundle.builder()
                            .tableSpec(tableSpec)
                            .queryResult(qr)
                            .joinDimension(joinDim)
                            .physicalDatabase(physicalDb)
                            .physicalSql(qr.getQuerySql())
                            .build());
                }

                Agent agent = resolveAgent(chatParseReq.getAgentId(), chatParseReq.getAgentVersion());
                ChatModelConfig modelConfig = resolveSynthesisModelConfig(agent);
                String executionMode = resolveParserParam(
                        ParserConfig.CROSS_DATASET_EXECUTION_MODE,
                        ParserConfig.CROSS_DATASET_MODE_AUTO);
                int maxFetchRows = resolveParserIntParam(
                        ParserConfig.CROSS_DATASET_MAX_FETCH_ROWS,
                        CrossDataSetFederationExecutor.DEFAULT_MAX_FETCH_ROWS);
                int l2MaxCard = resolveParserIntParam(
                        ParserConfig.CROSS_DATASET_BRIDGE_L2_MAX_CARDINALITY,
                        com.tencent.supersonic.chat.server.executor.cross.CrossDataSetEntityBridge
                                .DEFAULT_L2_MAX_CARDINALITY);
                DatabaseService databaseService = getBeanSafely(DatabaseService.class);

                CrossDataSetFederationExecutor.SynthesisOutcome outcome =
                        crossDataSetFederationExecutor.execute(
                                chatParseReq.getAgentId(), parseResp.getQueryId(), spec, bundles,
                                modelConfig, databaseService, executionMode, maxFetchRows, l2MaxCard);

                QueryResult synthesized = outcome.getQueryResult();
                synthesized.setRelatedResults(new ArrayList<>(branchResults));
                synthesized.setDecompositionStatus("SUCCEEDED");
                synthesized.setDecompositionWarning(parseResp.getDecompositionWarning());
                if (parseResp.getBizStatus() != null) {
                    synthesized.setBizStatus(parseResp.getBizStatus());
                }

                // Run DataInterpretProcessor ONCE on the final synthesized result
                runInterpretOnSynthesizedResult(chatParseReq, parseResp, agent, synthesized);

                PipelineTrace.attr("executionPath", outcome.getExecutionPath());
                PipelineTrace.attr("rowCount", synthesized.getQueryResults() == null
                        ? 0 : synthesized.getQueryResults().size());
                if (StringUtils.isNotBlank(outcome.getAlignmentSummary())) {
                    PipelineTrace.attr("alignmentSummary", outcome.getAlignmentSummary());
                }
                PipelineTrace.sql("跨数据集联邦联算 SQL", outcome.getSynthesisSql());
                PipelineTrace.summary("跨数据集联算完成 (" + outcome.getExecutionPath() + ") · "
                        + (synthesized.getQueryResults() == null ? 0 : synthesized.getQueryResults().size())
                        + " 行");
                return synthesized;
            } catch (Exception e) {
                log.warn("Cross-dataset synthesis failed; gracefully degrading to parallel results", e);
                PipelineTrace.status(TraceNode.TraceStatus.FALLBACK);
                PipelineTrace.summary("跨数据集联算失败，降级为并列结果: " + e.getMessage());
                return null;
            }
        });
    }

    private void runInterpretOnSynthesizedResult(ChatParseReq chatParseReq,
            ChatParseResp parseResp, Agent agent, QueryResult synthesized) {
        if (agent == null || synthesized == null) {
            return;
        }
        ChatExecuteReq synthExecReq = new ChatExecuteReq();
        synthExecReq.setQueryId(parseResp.getQueryId());
        synthExecReq.setParseId(1);
        synthExecReq.setQueryText(chatParseReq.getQueryText());
        synthExecReq.setChatId(chatParseReq.getChatId());
        synthExecReq.setAgentId(chatParseReq.getAgentId());
        synthExecReq.setAgentVersion(chatParseReq.getAgentVersion());
        synthExecReq.setUser(chatParseReq.getUser() == null
                ? User.getDefaultUser() : chatParseReq.getUser());
        synthExecReq.setSaveAnswer(chatParseReq.isSaveAnswer());
        synthExecReq.setStreamingResult(false);

        ExecuteContext synthCtx = new ExecuteContext(synthExecReq);
        synthCtx.setAgent(agent);
        synthCtx.setParseInfo(synthesized.getChatContext());
        synthCtx.setResponse(synthesized);
        for (ExecuteResultProcessor processor : executeResultProcessors) {
            if (processor instanceof DataInterpretProcessor) {
                PipelineTrace.runSpi("POST_PROCESS", processor,
                        () -> processor.accept(synthCtx),
                        () -> processor.process(synthCtx));
            }
        }
    }

    private ChatModelConfig resolveSynthesisModelConfig(Agent agent) {
        if (agent == null || agent.getChatAppConfig() == null) {
            return null;
        }
        for (String key : Arrays.asList(
                OnePassSCSqlGenStrategy.APP_KEY,
                NL2SQLParser.APP_KEY_QUERY_PLANNER,
                NL2SQLParser.APP_KEY_QUERY_DECOMPOSE)) {
            ChatApp app = agent.getChatAppConfig().get(key);
            if (app != null && app.getChatModelConfig() != null) {
                return app.getChatModelConfig();
            }
        }
        return agent.getChatAppConfig().values().stream()
                .filter(app -> app != null && app.getChatModelConfig() != null)
                .map(ChatApp::getChatModelConfig)
                .findFirst().orElse(null);
    }

    private SchemaElement resolveJoinDimensionSchema(Long dataSetId, String joinKey) {
        if (dataSetId == null || StringUtils.isBlank(joinKey)) {
            return null;
        }
        try {
            if (semanticLayerService == null) {
                return null;
            }
            DataSetSchema schema = semanticLayerService.getDataSetSchema(dataSetId);
            if (schema == null || CollectionUtils.isEmpty(schema.getDimensions())) {
                return null;
            }
            String lower = joinKey.trim().toLowerCase(Locale.ROOT);
            for (SchemaElement dim : schema.getDimensions()) {
                if (dim == null) {
                    continue;
                }
                if (lower.equalsIgnoreCase(StringUtils.trimToEmpty(dim.getName()))
                        || lower.equalsIgnoreCase(StringUtils.trimToEmpty(dim.getBizName()))) {
                    return dim;
                }
                if (!CollectionUtils.isEmpty(dim.getAlias()) && dim.getAlias().stream()
                        .anyMatch(a -> lower.equalsIgnoreCase(StringUtils.trimToEmpty(a)))) {
                    return dim;
                }
            }
        } catch (Exception e) {
            log.debug("Could not resolve join dimension schema for dataSetId={}", dataSetId, e);
        }
        return null;
    }

    private DatabaseResp resolveSingleDatabaseForDataSet(Long dataSetId) {
        if (dataSetId == null) {
            return null;
        }
        try {
            DataSetService dsService = getBeanSafely(DataSetService.class);
            ModelService modelService = getBeanSafely(ModelService.class);
            DatabaseService dbService = getBeanSafely(DatabaseService.class);
            if (dsService == null || modelService == null || dbService == null) {
                return null;
            }
            com.tencent.supersonic.headless.api.pojo.response.DataSetResp ds =
                    dsService.getDataSet(dataSetId);
            if (ds == null || ds.getDataSetDetail() == null
                    || CollectionUtils.isEmpty(ds.getDataSetDetail().getDataSetModelConfigs())) {
                return null;
            }
            Long dbId = null;
            for (com.tencent.supersonic.headless.api.pojo.DataSetModelConfig cfg :
                    ds.getDataSetDetail().getDataSetModelConfigs()) {
                if (cfg == null || cfg.getId() == null) {
                    continue;
                }
                com.tencent.supersonic.headless.api.pojo.response.ModelResp model =
                        modelService.getModel(cfg.getId());
                if (model == null || model.getDatabaseId() == null) {
                    return null;
                }
                if (dbId == null) {
                    dbId = model.getDatabaseId();
                } else if (!dbId.equals(model.getDatabaseId())) {
                    return null;
                }
            }
            return dbId == null ? null : dbService.getDatabase(dbId);
        } catch (Exception e) {
            log.debug("Could not resolve physical database for dataSetId={}", dataSetId, e);
            return null;
        }
    }

    private String resolveParserParam(com.tencent.supersonic.common.pojo.Parameter param,
            String defaultVal) {
        try {
            ParserConfig cfg = getBeanSafely(ParserConfig.class);
            if (cfg != null) {
                String v = cfg.getParameterValue(param);
                if (StringUtils.isNotBlank(v)) {
                    return v.trim();
                }
            }
        } catch (Exception ignored) {
            // fallback
        }
        return defaultVal;
    }

    private int resolveParserIntParam(com.tencent.supersonic.common.pojo.Parameter param,
            int defaultVal) {
        String raw = resolveParserParam(param, null);
        if (StringUtils.isNotBlank(raw)) {
            try {
                int parsed = Integer.parseInt(raw);
                if (parsed > 0) {
                    return parsed;
                }
            } catch (NumberFormatException ignored) {
                // fallback
            }
        }
        return defaultVal;
    }

    private <T> T getBeanSafely(Class<T> clazz) {
        try {
            return ContextUtils.getBean(clazz);
        } catch (Exception e) {
            return null;
        }
    }

    private List<QueryResult> executePendingSubQuestions(ChatParseReq parentRequest,
            QueryResult upstreamResult, int dependencyDepth) {
        SemanticParseInfo upstreamParse = upstreamResult.getChatContext();
        if (upstreamParse == null || upstreamParse.getProperties() == null) {
            return Collections.emptyList();
        }
        Object pendingValue = upstreamParse.getProperties().get("pendingSubQuestions");
        if (pendingValue == null) {
            return Collections.emptyList();
        }
        List<SubQuestion> pendingQuestions;
        try {
            pendingQuestions = JSON.parseArray(JSON.toJSONString(pendingValue), SubQuestion.class);
        } catch (RuntimeException e) {
            log.warn("Stored dependent subquestion metadata is invalid", e);
            return Collections.emptyList();
        }
        if (CollectionUtils.isEmpty(pendingQuestions)) {
            return Collections.emptyList();
        }

        List<QueryResult> results = new ArrayList<>();
        for (SubQuestion subQuestion : pendingQuestions) {
            QueryResult related = PipelineTrace.span("EXECUTING",
                    "DependentSubQuestion#" + subQuestion.getId(), "SUB_QUESTION", () -> {
                        PipelineTrace.attr("subQuestionId", subQuestion.getId());
                        PipelineTrace.attr("dataSetId", subQuestion.getDataSetId());
                        PipelineTrace.attr("rewrittenQuestion", subQuestion.getRewrittenQuestion());
                        QueryResult item = executeSinglePendingSubQuestion(
                                parentRequest, upstreamResult, subQuestion, dependencyDepth);
                        PipelineTrace.attr("decompositionStatus", item.getDecompositionStatus());
                        if ("SKIPPED".equals(item.getDecompositionStatus())) {
                            PipelineTrace.status(TraceNode.TraceStatus.SKIPPED);
                            PipelineTrace.summary(StringUtils.defaultIfBlank(
                                    item.getErrorMsg(), "依赖子问题已跳过"));
                        } else if (item.getQueryState() != QueryState.SUCCESS) {
                            PipelineTrace.status(TraceNode.TraceStatus.FAILED);
                            PipelineTrace.summary(StringUtils.defaultIfBlank(
                                    item.getErrorMsg(), "依赖子问题执行失败"));
                        } else {
                            PipelineTrace.summary("依赖子问题#" + subQuestion.getId() + ": "
                                    + item.getSubQuestionText());
                        }
                        return item;
                    });
            results.add(related);
        }
        return results;
    }

    private QueryResult executeSinglePendingSubQuestion(ChatParseReq parentRequest,
            QueryResult upstreamResult, SubQuestion subQuestion, int dependencyDepth) {
        QueryResult related = new QueryResult();
        related.setSubQuestionId(subQuestion.getId());
        related.setSubQuestionText(subQuestion.getRewrittenQuestion());
        related.setSubQuestionDataSetId(subQuestion.getDataSetId());
        try {
            if (dependencyDepth >= MAX_DEPENDENCY_DEPTH) {
                related.setQueryState(QueryState.INVALID);
                related.setDecompositionStatus("FAILED");
                related.setErrorMsg("Maximum dependent subquestion depth reached");
                return related;
            }
            if (!CollectionUtils.isEmpty(upstreamResult.getQueryResults())
                    && upstreamResult.getQueryResults().size() > 1) {
                related.setQueryState(QueryState.INVALID);
                related.setDecompositionStatus("FAILED");
                related.setErrorMsg("Dependency returned multiple rows; a single value is required");
                return related;
            }
            DependencySlotMatch slotMatch = resolveDependencySlot(upstreamResult,
                    subQuestion.getDependencySlot());
            String slotValue = slotMatch.value;
            PipelineTrace.attr("dependencySlot#" + subQuestion.getId(), slotValue);
            if (slotMatch.failureMessage != null) {
                related.setQueryState(QueryState.INVALID);
                related.setDecompositionStatus("FAILED");
                related.setErrorMsg(slotMatch.failureMessage);
                return related;
            }
            if (StringUtils.isBlank(slotValue)
                    || slotValue.length() > MAX_DEPENDENCY_SLOT_LENGTH) {
                related.setQueryState(QueryState.INVALID);
                related.setDecompositionStatus("FAILED");
                String slotLabel = StringUtils.defaultIfBlank(
                        StringUtils.trim(subQuestion.getDependencySlot()), "未命名字段");
                related.setErrorMsg(StringUtils.isBlank(slotValue)
                        ? "依赖字段「" + slotLabel + "」的上游结果值为空，未执行后续查询。"
                        : "依赖字段「" + slotLabel
                                + "」的上游结果值超过安全长度限制，未执行后续查询。");
                return related;
            }
            String expandedQuestion =
                    subQuestion.getRewrittenQuestion().replace("{{slot}}", slotValue);
            PipelineTrace.attr("expandedQuestion#" + subQuestion.getId(), expandedQuestion);
            if (expandedQuestion.length() > 2000
                    || expandedQuestion.contains("{{slot}}")) {
                related.setQueryState(QueryState.INVALID);
                related.setDecompositionStatus("FAILED");
                related.setErrorMsg("Dependent subquestion could not be safely expanded");
                return related;
            }
            ChatParseReq childRequest = ChatParseReq.builder()
                    .queryText(expandedQuestion)
                    .chatId(parentRequest.getChatId())
                    .agentId(parentRequest.getAgentId())
                    .agentVersion(parentRequest.getAgentVersion())
                    .dataSetId(subQuestion.getDataSetId())
                    .user(parentRequest.getUser())
                    .queryFilters(subQuestion.getQueryFilters())
                    .saveAnswer(parentRequest.isSaveAnswer())
                    .decompositionChild(true)
                    .pendingSubQuestions(subQuestion.getPendingSubQuestions())
                    .build();
            QueryResult childResult = parseAndExecute(childRequest, dependencyDepth + 1);
            if (childResult == null) {
                related.setQueryState(QueryState.INVALID);
                related.setDecompositionStatus("FAILED");
                related.setErrorMsg("Dependent subquestion returned no result");
            } else {
                related = childResult;
                related.setSubQuestionId(subQuestion.getId());
                related.setSubQuestionText(expandedQuestion);
                related.setSubQuestionDataSetId(subQuestion.getDataSetId());
                related.setDecompositionStatus(deriveDecompositionStatus(related));
            }
        } catch (Exception e) {
            log.warn("Dependent subquestion {} execution failed", subQuestion.getId(), e);
            related.setQueryState(QueryState.INVALID);
            related.setDecompositionStatus("FAILED");
            related.setErrorMsg("Dependent subquestion execution failed");
        }
        return related;
    }

    private String deriveDecompositionStatus(QueryResult result) {
        if (!QueryState.SUCCESS.equals(result.getQueryState())) {
            return "FAILED";
        }
        return isResultComplete(result) ? "SUCCEEDED" : "PARTIAL";
    }

    private boolean hasPendingSubQuestions(QueryResult result) {
        SemanticParseInfo parse = result.getChatContext();
        if (parse == null || parse.getProperties() == null) {
            return false;
        }
        Object pending = parse.getProperties().get("pendingSubQuestions");
        return pending instanceof List<?> && !((List<?>) pending).isEmpty();
    }

    private String normalizeDependencyColumn(String column) {
        if (StringUtils.isBlank(column)) {
            return "";
        }
        return column.trim().toLowerCase(Locale.ROOT)
                .replace(" ", "")
                .replace("_", "")
                .replace("-", "")
                .replace("名称", "")
                .replace("name", "");
    }

    private Integer toInteger(Object value) {
        if (value instanceof Number) {
            return ((Number) value).intValue();
        }
        if (value == null) {
            return null;
        }
        try {
            return Integer.valueOf(value.toString());
        } catch (NumberFormatException e) {
            return null;
        }
    }

    private boolean isResultComplete(QueryResult result) {
        if (!QueryState.SUCCESS.equals(result.getQueryState())) {
            return false;
        }
        if (result.getDecompositionStatus() != null
                && !"SUCCEEDED".equals(result.getDecompositionStatus())) {
            return false;
        }
        if (CollectionUtils.isEmpty(result.getRelatedResults())) {
            return true;
        }
        return result.getRelatedResults().stream().allMatch(this::isResultComplete);
    }

    String extractDependencySlot(QueryResult result, String dependencySlot) {
        return resolveDependencySlot(result, dependencySlot).value;
    }

    /**
     * Resolves a dependency value from the single upstream result row. A dependency slot may use
     * either the result row key (the physical/semantic column label) or the display name exposed by
     * the upstream {@link QueryColumn} metadata. The display name is only used to locate its
     * corresponding row key, never as a reason to read an unrelated column.
     */
    private DependencySlotMatch resolveDependencySlot(QueryResult result, String dependencySlot) {
        if (CollectionUtils.isEmpty(result.getQueryResults())) {
            return DependencySlotMatch.failure(
                    "上游查询未返回可用于依赖字段取值的查询结果，未执行后续查询。");
        }
        if (result.getQueryResults().size() > 1) {
            return DependencySlotMatch.failure(
                    "Dependency returned multiple rows; a single value is required");
        }
        Map<String, Object> firstRow = result.getQueryResults().get(0);
        String requestedSlot = StringUtils.trim(dependencySlot);
        if (firstRow == null || firstRow.isEmpty()) {
            return DependencySlotMatch.failure(StringUtils.isBlank(requestedSlot)
                    ? "上游查询结果中没有可用于依赖取值的字段，未执行后续查询。"
                    : "上游查询结果中未找到依赖字段「" + requestedSlot + "」，未执行后续查询。");
        }
        if (StringUtils.isBlank(requestedSlot)) {
            Object firstValue = firstRow.values().iterator().next();
            return firstValue == null
                    ? DependencySlotMatch.failure("上游查询返回的依赖值为空，未执行后续查询。")
                    : DependencySlotMatch.success(String.valueOf(firstValue));
        }
        for (Map.Entry<String, Object> entry : firstRow.entrySet()) {
            if (requestedSlot.equalsIgnoreCase(entry.getKey())) {
                return slotValueMatch(entry.getValue(), requestedSlot);
            }
        }
        String normalizedSlot = normalizeDependencyColumn(requestedSlot);
        if (StringUtils.isNotBlank(normalizedSlot)) {
            for (Map.Entry<String, Object> entry : firstRow.entrySet()) {
                if (normalizedSlot.equals(normalizeDependencyColumn(entry.getKey()))) {
                    return slotValueMatch(entry.getValue(), requestedSlot);
                }
            }
        }
        List<String> metadataRowKeys = findDependencyRowKeysByColumnMetadata(
                firstRow, result.getQueryColumns(), requestedSlot, normalizedSlot);
        if (metadataRowKeys.size() > 1) {
            return DependencySlotMatch.failure("依赖字段「" + requestedSlot
                    + "」匹配到多个上游结果列，无法确定取值，未执行后续查询。");
        }
        if (metadataRowKeys.size() == 1) {
            return slotValueMatch(firstRow.get(metadataRowKeys.get(0)), requestedSlot);
        }
        if ("page".equals(normalizedSlot) || "页面".equals(normalizedSlot)) {
            for (Map.Entry<String, Object> entry : firstRow.entrySet()) {
                String normalizedKey = normalizeDependencyColumn(entry.getKey());
                if (normalizedKey.contains("页面") || normalizedKey.contains("page")) {
                    return slotValueMatch(entry.getValue(), requestedSlot);
                }
            }
        }
        return DependencySlotMatch.failure(
                "上游查询结果中未找到依赖字段「" + requestedSlot + "」，未执行后续查询。");
    }

    private List<String> findDependencyRowKeysByColumnMetadata(Map<String, Object> firstRow,
            List<QueryColumn> queryColumns, String requestedSlot, String normalizedSlot) {
        if (CollectionUtils.isEmpty(queryColumns)) {
            return Collections.emptyList();
        }
        Set<String> rowKeys = new LinkedHashSet<>();
        for (QueryColumn column : queryColumns) {
            if (column == null || StringUtils.isBlank(column.getBizName())
                    || !matchesDependencyColumn(requestedSlot, normalizedSlot, column)) {
                continue;
            }
            String rowKey = findRowKey(firstRow, column.getBizName());
            if (rowKey != null) {
                rowKeys.add(rowKey);
            }
        }
        return new ArrayList<>(rowKeys);
    }

    private boolean matchesDependencyColumn(String requestedSlot, String normalizedSlot,
            QueryColumn column) {
        if (StringUtils.equalsIgnoreCase(requestedSlot, StringUtils.trim(column.getName()))
                || StringUtils.equalsIgnoreCase(requestedSlot,
                        StringUtils.trim(column.getBizName()))
                || StringUtils.equalsIgnoreCase(requestedSlot,
                        StringUtils.trim(column.getNameEn()))) {
            return true;
        }
        if (StringUtils.isBlank(normalizedSlot)) {
            return false;
        }
        return normalizedSlot.equals(normalizeDependencyColumn(column.getName()))
                || normalizedSlot.equals(normalizeDependencyColumn(column.getBizName()))
                || normalizedSlot.equals(normalizeDependencyColumn(column.getNameEn()));
    }

    private String findRowKey(Map<String, Object> firstRow, String columnBizName) {
        if (firstRow.containsKey(columnBizName)) {
            return columnBizName;
        }
        for (String rowKey : firstRow.keySet()) {
            if (StringUtils.equalsIgnoreCase(columnBizName, rowKey)) {
                return rowKey;
            }
        }
        return null;
    }

    private DependencySlotMatch slotValueMatch(Object value, String dependencySlot) {
        return value == null
                ? DependencySlotMatch.failure("依赖字段「" + dependencySlot
                        + "」的上游结果值为空，未执行后续查询。")
                : DependencySlotMatch.success(String.valueOf(value));
    }

    private static final class DependencySlotMatch {
        private final String value;
        private final String failureMessage;

        private DependencySlotMatch(String value, String failureMessage) {
            this.value = value;
            this.failureMessage = failureMessage;
        }

        private static DependencySlotMatch success(String value) {
            return new DependencySlotMatch(value, null);
        }

        private static DependencySlotMatch failure(String failureMessage) {
            return new DependencySlotMatch(null, failureMessage);
        }
    }

    private boolean isSubQuestionCompleted(List<QueryResult> results, Integer subQuestionId) {
        for (QueryResult result : results) {
            if (Objects.equals(result.getSubQuestionId(), subQuestionId)
                    && "SUCCEEDED".equals(result.getDecompositionStatus())) {
                return true;
            }
            if (!CollectionUtils.isEmpty(result.getRelatedResults())
                    && isSubQuestionCompleted(result.getRelatedResults(), subQuestionId)) {
                return true;
            }
        }
        return false;
    }

    private boolean hasSubQuestionResult(List<QueryResult> results, Integer subQuestionId) {
        for (QueryResult result : results) {
            if (Objects.equals(result.getSubQuestionId(), subQuestionId)
                    || (!CollectionUtils.isEmpty(result.getRelatedResults())
                            && hasSubQuestionResult(result.getRelatedResults(), subQuestionId))) {
                return true;
            }
        }
        return false;
    }

    private ParseContext buildParseContext(ChatParseReq chatParseReq, ChatParseResp chatParseResp) {
        Agent agent = resolveAgent(chatParseReq.getAgentId(), chatParseReq.getAgentVersion());
        return buildParseContext(chatParseReq, chatParseResp, agent);
    }

    private ParseContext buildParseContext(
            ChatParseReq chatParseReq, ChatParseResp chatParseResp, Agent agent) {
        ParseContext parseContext = new ParseContext(chatParseReq, chatParseResp);
        parseContext.setAgent(agent);
        return parseContext;
    }

    private ExecuteContext buildExecuteContext(ChatExecuteReq chatExecuteReq) {
        ExecuteContext executeContext = new ExecuteContext(chatExecuteReq);
        SemanticParseInfo parseInfo = chatManageService.getParseInfo(chatExecuteReq.getQueryId(),
                chatExecuteReq.getParseId());
        Agent agent = resolveAgent(chatExecuteReq.getAgentId(), chatExecuteReq.getAgentVersion());
        executeContext.setAgent(agent);
        executeContext.setParseInfo(parseInfo);
        return executeContext;
    }

    private Agent resolveAgent(Integer agentId, Integer agentVersion) {
        if (agentService == null || agentId == null) {
            return null;
        }
        return agentVersion != null
                ? agentService.getAgent(agentId, agentVersion)
                : agentService.getAgent(agentId);
    }

    @Override
    public Object queryData(ChatQueryDataReq chatQueryDataReq, User user) throws Exception {
        ChatQueryDO stored = chatQueryDataReq.getQueryId() == null || chatManageService == null
                ? null : chatManageService.getChatQueryDO(chatQueryDataReq.getQueryId());
        Agent agent = stored == null || stored.getAgentId() == null || agentService == null
                ? null : agentService.getAgent(stored.getAgentId());
        boolean openRootTrace = !PipelineTrace.isActive() && isAgentDebugEnabled(agent);
        PipelineTraceContext.SessionScope traceScope =
                PipelineTrace.open("QUERY_DATA", "条件调整重查", openRootTrace);
        try {
            Integer parseId = chatQueryDataReq.getParseId();
            SemanticParseInfo parseInfo =
                    chatManageService.getParseInfo(chatQueryDataReq.getQueryId(), parseId);
            mergeParseInfo(parseInfo, chatQueryDataReq);
            DataSetSchema dataSetSchema =
                    semanticLayerService.getDataSetSchema(parseInfo.getDataSetId());

            SemanticQuery semanticQuery = QueryManager.createQuery(parseInfo.getQueryMode());
            semanticQuery.setParseInfo(parseInfo);

            if (LLMSqlQuery.QUERY_MODE.equalsIgnoreCase(parseInfo.getQueryMode())) {
                handleLLMQueryMode(chatQueryDataReq, semanticQuery, dataSetSchema, user);
            } else {
                handleRuleQueryMode(semanticQuery, dataSetSchema, user);
            }

            return executeQuery(semanticQuery, user);
        } catch (Throwable t) {
            if (traceScope.isActive()) {
                PipelineTrace.error(t);
                PipelineTrace.summary(StringUtils.defaultIfBlank(
                        t.getMessage(), t.getClass().getSimpleName()));
            }
            throw t;
        } finally {
            if (traceScope.isActive()) {
                TraceNode root = traceScope.finish();
                traceScope.close();
                persistTracePhase(chatQueryDataReq.getQueryId(), "QUERY_DATA", root);
            } else {
                traceScope.close();
            }
        }
    }

    private List<String> getFieldsFromSql(SemanticParseInfo parseInfo) {
        SqlInfo sqlInfo = parseInfo.getSqlInfo();
        if (Objects.isNull(sqlInfo) || StringUtils.isNotBlank(sqlInfo.getCorrectedS2SQL())) {
            return new ArrayList<>();
        }
        return SqlSelectHelper.getAllSelectFields(sqlInfo.getCorrectedS2SQL());
    }

    private void handleLLMQueryMode(ChatQueryDataReq chatQueryDataReq, SemanticQuery semanticQuery,
            DataSetSchema dataSetSchema, User user) throws Exception {
        SemanticParseInfo parseInfo = semanticQuery.getParseInfo();
        addDrillDownDimensions(chatQueryDataReq, parseInfo, dataSetSchema);
        String rebuiltS2SQL;
        if (checkMetricReplace(chatQueryDataReq, parseInfo)) {
            log.info("rebuild S2SQL with adjusted metrics!");
            SchemaElement metricToReplace = chatQueryDataReq.getMetrics().iterator().next();
            rebuiltS2SQL = replaceMetrics(parseInfo, metricToReplace);
        } else {
            log.info("rebuild S2SQL with adjusted filters!");
            rebuiltS2SQL = replaceFilters(chatQueryDataReq, parseInfo, dataSetSchema);
        }
        // reset SqlInfo and request re-translation
        parseInfo.getSqlInfo().setCorrectedS2SQL(rebuiltS2SQL);
        parseInfo.getSqlInfo().setParsedS2SQL(rebuiltS2SQL);
        parseInfo.getSqlInfo().setQuerySQL(null);
        SemanticQueryReq semanticQueryReq = semanticQuery.buildSemanticQueryReq();
        SemanticTranslateResp explain = semanticLayerService.translate(semanticQueryReq, user);
        parseInfo.getSqlInfo().setQuerySQL(explain.getQuerySQL());
    }

    private void addDrillDownDimensions(ChatQueryDataReq chatQueryDataReq,
            SemanticParseInfo parseInfo, DataSetSchema dataSetSchema) {
        Set<SchemaElement> requestDimensions = chatQueryDataReq.getDimensions();
        if (!QueryType.AGGREGATE.equals(parseInfo.getQueryType())
                || CollectionUtils.isEmpty(requestDimensions)) {
            return;
        }
        SqlInfo sqlInfo = parseInfo.getSqlInfo();
        if (Objects.isNull(sqlInfo) || StringUtils.isBlank(sqlInfo.getCorrectedS2SQL())
                || SqlValidHelper.isComplexSQL(sqlInfo.getCorrectedS2SQL())) {
            return;
        }
        String correctorSql = sqlInfo.getCorrectedS2SQL();
        Set<String> selectFields = SqlSelectHelper.gePureSelectFields(correctorSql).stream()
                .map(SqlSelectHelper::normalizeIdentifier).collect(Collectors.toSet());
        Set<String> groupByFields = SqlSelectHelper.getGroupByFields(correctorSql).stream()
                .map(SqlSelectHelper::normalizeIdentifier).collect(Collectors.toSet());
        Set<String> parsedDimensionNames = parseInfo.getDimensions().stream()
                .map(SchemaElement::getName).collect(Collectors.toSet());
        List<String> addFields = new ArrayList<>();
        List<SchemaElement> addDimensions = new ArrayList<>();
        for (SchemaElement requestDimension : requestDimensions) {
            SchemaElement schemaDimension = matchSchemaDimension(requestDimension, dataSetSchema);
            if (Objects.isNull(schemaDimension) || StringUtils.isBlank(schemaDimension.getName())) {
                continue;
            }
            Set<String> candidates = dimensionIdentities(schemaDimension);
            if (candidates.stream().anyMatch(selectFields::contains)
                    || candidates.stream().anyMatch(groupByFields::contains)
                    || candidates.stream().anyMatch(parsedDimensionNames::contains)) {
                continue;
            }
            addFields.add(quoteField(schemaDimension.getName()));
            addDimensions.add(schemaDimension);
        }
        if (addFields.isEmpty()) {
            return;
        }
        String rebuiltS2SQL = SqlAddHelper.addFieldsToSelect(correctorSql, addFields);
        rebuiltS2SQL = addFieldsToGroupBy(rebuiltS2SQL, addFields);
        sqlInfo.setCorrectedS2SQL(rebuiltS2SQL);
        sqlInfo.setParsedS2SQL(rebuiltS2SQL);
        parseInfo.getDimensions().addAll(addDimensions);
        log.info("addDrillDownDimensions:{}", addFields);
    }

    private String addFieldsToGroupBy(String sql, List<String> fields) {
        Select select = SqlSelectHelper.getSelect(sql);
        if (Objects.isNull(select)) {
            return sql;
        }
        for (PlainSelect plainSelect : SqlSelectHelper.getPlainSelect(select)) {
            if (Objects.isNull(plainSelect)) {
                continue;
            }
            GroupByElement groupByElement = plainSelect.getGroupBy();
            if (Objects.isNull(groupByElement)) {
                groupByElement = new GroupByElement();
                plainSelect.setGroupByElement(groupByElement);
            }
            for (String field : fields) {
                groupByElement.addGroupByExpression(new Column(field));
            }
        }
        return select.toString();
    }

    private SchemaElement matchSchemaDimension(SchemaElement requestDimension,
            DataSetSchema dataSetSchema) {
        for (SchemaElement schemaDimension : dataSetSchema.getDimensions()) {
            if (StringUtils.equals(requestDimension.getName(), schemaDimension.getName())
                    || StringUtils.equals(requestDimension.getName(),
                            schemaDimension.getBizName())
                    || StringUtils.equals(requestDimension.getBizName(),
                            schemaDimension.getName())
                    || StringUtils.equals(requestDimension.getBizName(),
                            schemaDimension.getBizName())) {
                return schemaDimension;
            }
            if (schemaDimension.getAlias() != null
                    && (schemaDimension.getAlias().contains(requestDimension.getName())
                            || schemaDimension.getAlias()
                                    .contains(requestDimension.getBizName()))) {
                return schemaDimension;
            }
        }
        return null;
    }

    private Set<String> dimensionIdentities(SchemaElement dimension) {
        Set<String> identities = new LinkedHashSet<>();
        if (StringUtils.isNotBlank(dimension.getName())) {
            identities.add(dimension.getName());
        }
        if (StringUtils.isNotBlank(dimension.getBizName())) {
            identities.add(dimension.getBizName());
        }
        if (dimension.getAlias() != null) {
            dimension.getAlias().stream().filter(StringUtils::isNotBlank).forEach(identities::add);
        }
        return identities;
    }

    private String quoteField(String name) {
        return "`" + name + "`";
    }

    private void handleRuleQueryMode(SemanticQuery semanticQuery, DataSetSchema dataSetSchema,
            User user) {
        log.info("rule begin replace metrics and revise filters!");
        validFilter(semanticQuery.getParseInfo().getDimensionFilters());
        validFilter(semanticQuery.getParseInfo().getMetricFilters());
        semanticQuery.buildS2Sql(dataSetSchema);
    }

    private QueryResult executeQuery(SemanticQuery semanticQuery, User user) throws Exception {
        SemanticQueryReq semanticQueryReq = semanticQuery.buildSemanticQueryReq();
        SemanticParseInfo parseInfo = semanticQuery.getParseInfo();
        QueryResult queryResult = doExecution(semanticQueryReq, parseInfo.getQueryMode(), user);
        queryResult.setChatContext(semanticQuery.getParseInfo());
        parseInfo.getSqlInfo().setQuerySQL(queryResult.getQuerySql());
        return queryResult;
    }

    private boolean checkMetricReplace(ChatQueryDataReq chatQueryDataReq,
            SemanticParseInfo parseInfo) {
        List<String> oriFields = getFieldsFromSql(parseInfo);
        Set<SchemaElement> metrics = chatQueryDataReq.getMetrics();
        if (CollectionUtils.isEmpty(oriFields) || CollectionUtils.isEmpty(metrics)) {
            return false;
        }
        List<String> metricNames =
                metrics.stream().map(SchemaElement::getName).collect(Collectors.toList());
        return !oriFields.containsAll(metricNames);
    }

    private String replaceFilters(ChatQueryDataReq queryData, SemanticParseInfo parseInfo,
            DataSetSchema dataSetSchema) {
        String correctorSql = parseInfo.getSqlInfo().getCorrectedS2SQL();
        log.info("correctorSql before replacing:{}", correctorSql);
        // get where filter and having filter
        List<FieldExpression> whereExpressionList =
                SqlSelectHelper.getWhereExpressions(correctorSql);

        // replace where filter
        List<Expression> addWhereConditions = new ArrayList<>();
        Set<String> removeWhereFieldNames =
                updateFilters(whereExpressionList, queryData.getDimensionFilters(),
                        parseInfo.getDimensionFilters(), addWhereConditions);

        Map<String, Map<String, String>> filedNameToValueMap = new HashMap<>();
        List<Expression> dateConditions = new ArrayList<>();
        Set<String> removeDataFieldNames = updateDateInfo(queryData, parseInfo, dataSetSchema,
                filedNameToValueMap, whereExpressionList, dateConditions);

        if (!removeDataFieldNames.isEmpty()) {
            correctorSql = replaceDateConditions(correctorSql, removeDataFieldNames, dateConditions);
        }

        correctorSql = SqlReplaceHelper.replaceValue(correctorSql, filedNameToValueMap);
        correctorSql = SqlRemoveHelper.removeWhereCondition(correctorSql, removeWhereFieldNames);

        // replace having filter
        List<FieldExpression> havingExpressionList =
                SqlSelectHelper.getHavingExpressions(correctorSql);
        List<Expression> addHavingConditions = new ArrayList<>();
        Set<String> removeHavingFieldNames =
                updateFilters(havingExpressionList, queryData.getDimensionFilters(),
                        parseInfo.getDimensionFilters(), addHavingConditions);
        correctorSql = SqlReplaceHelper.replaceHavingValue(correctorSql, new HashMap<>());
        correctorSql = SqlRemoveHelper.removeHavingCondition(correctorSql, removeHavingFieldNames);

        correctorSql = SqlAddHelper.addWhere(correctorSql, addWhereConditions);
        correctorSql = SqlAddHelper.addHaving(correctorSql, addHavingConditions);
        log.info("correctorSql after replacing:{}", correctorSql);
        return correctorSql;
    }

    private String replaceDateConditions(String sql, Set<String> fields, List<Expression> conditions) {
        Select select = SqlSelectHelper.getSelect(sql);
        if (select == null) {
            throw new IllegalArgumentException("Cannot replace date filters in a non-select SQL");
        }
        for (PlainSelect plainSelect : SqlSelectHelper.getPlainSelect(select)) {
            if (plainSelect == null || plainSelect.getWhere() == null) {
                continue;
            }
            Set<FieldExpression> expressions = new HashSet<>();
            plainSelect.getWhere().accept(new FieldAndValueAcquireVisitor(expressions));
            if (expressions.stream().noneMatch(expression -> fields.contains(expression.getFieldName()))) {
                continue;
            }
            Map<String, Column> dateColumns = new LinkedHashMap<>();
            plainSelect.getWhere().accept(new ExpressionVisitorAdapter() {
                @Override
                public void visit(Column column) {
                    if (fields.contains(column.getColumnName())) {
                        dateColumns.putIfAbsent(column.getFullyQualifiedName(), column);
                    }
                }
            });
            if (dateColumns.isEmpty()) {
                throw new IllegalArgumentException("Cannot locate date column in SQL filter");
            }
            List<Expression> qualifiedConditions = new ArrayList<>();
            for (Column column : dateColumns.values()) {
                for (Expression condition : conditions) {
                    ComparisonOperator original = (ComparisonOperator) condition;
                    ComparisonOperator replacement;
                    if (condition instanceof GreaterThanEquals) {
                        replacement = new GreaterThanEquals();
                    } else if (condition instanceof MinorThanEquals) {
                        replacement = new MinorThanEquals();
                    } else {
                        throw new IllegalArgumentException("Unsupported date filter: " + condition);
                    }
                    replacement.setLeftExpression(column);
                    replacement.setRightExpression(original.getRightExpression());
                    qualifiedConditions.add(replacement);
                }
            }
            String updated = SqlRemoveHelper.removeWhereCondition(plainSelect.toString(), fields);
            updated = SqlAddHelper.addWhere(updated, qualifiedConditions);
            Select updatedSelect = SqlSelectHelper.getSelect(updated);
            if (!(updatedSelect instanceof PlainSelect)) {
                throw new IllegalArgumentException("Cannot replace date filters in SQL: " + updated);
            }
            plainSelect.setWhere(((PlainSelect) updatedSelect).getWhere());
        }
        return select.toString();
    }

    private String replaceMetrics(SemanticParseInfo parseInfo, SchemaElement metric) {
        List<String> oriMetrics = parseInfo.getMetrics().stream().map(SchemaElement::getName)
                .collect(Collectors.toList());
        String correctorSql = parseInfo.getSqlInfo().getCorrectedS2SQL();
        log.info("before replaceMetrics:{}", correctorSql);
        log.info("filteredMetrics:{},metrics:{}", oriMetrics, metric);
        Map<String, Pair<String, String>> fieldMap = new HashMap<>();
        if (!CollectionUtils.isEmpty(oriMetrics) && !oriMetrics.contains(metric.getName())) {
            fieldMap.put(oriMetrics.get(0), Pair.of(metric.getName(), metric.getDefaultAgg()));
            correctorSql = SqlReplaceHelper.replaceAggFields(correctorSql, fieldMap);
        }
        log.info("after replaceMetrics:{}", correctorSql);
        return correctorSql;
    }

    private QueryResult doExecution(SemanticQueryReq semanticQueryReq, String queryMode, User user)
            throws Exception {
        SemanticQueryResp queryResp = semanticLayerService.queryByReq(semanticQueryReq, user);
        QueryResult queryResult = new QueryResult();

        if (queryResp != null) {
            queryResult.setQueryAuthorization(queryResp.getQueryAuthorization());
            queryResult.setQuerySql(queryResp.getSql());
            queryResult.setQueryResults(queryResp.getResultList());
            queryResult.setQueryColumns(queryResp.getColumns());
        } else {
            queryResult.setQueryResults(new ArrayList<>());
            queryResult.setQueryColumns(new ArrayList<>());
        }

        queryResult.setQueryMode(queryMode);
        queryResult.setQueryState(QueryState.SUCCESS);
        return queryResult;
    }

    private Set<String> updateDateInfo(ChatQueryDataReq queryData, SemanticParseInfo parseInfo,
            DataSetSchema dataSetSchema, Map<String, Map<String, String>> filedNameToValueMap,
            List<FieldExpression> fieldExpressionList, List<Expression> addConditions) {
        Set<String> removeFieldNames = new HashSet<>();
        if (Objects.isNull(queryData.getDateInfo())) {
            return removeFieldNames;
        }
        if (queryData.getDateInfo().getUnit() > 1) {
            queryData.getDateInfo()
                    .setStartDate(DateUtils.getBeforeDate(queryData.getDateInfo().getUnit() + 1));
            queryData.getDateInfo().setEndDate(DateUtils.getBeforeDate(0));
        }
        SchemaElement partitionDimension = dataSetSchema.getPartitionDimension();
        // startDate equals to endDate
        for (FieldExpression fieldExpression : fieldExpressionList) {
            if (partitionDimension.getName().equals(fieldExpression.getFieldName())) {
                // first remove,then add
                removeFieldNames.add(partitionDimension.getName());
                GreaterThanEquals greaterThanEquals = new GreaterThanEquals();
                addTimeFilters(queryData.getDateInfo().getStartDate(), greaterThanEquals,
                        addConditions, partitionDimension);
                MinorThanEquals minorThanEquals = new MinorThanEquals();
                addTimeFilters(queryData.getDateInfo().getEndDate(), minorThanEquals, addConditions,
                        partitionDimension);
                break;
            }
        }
        for (FieldExpression fieldExpression : fieldExpressionList) {
            for (QueryFilter queryFilter : queryData.getDimensionFilters()) {
                if (queryFilter.getOperator().equals(FilterOperatorEnum.LIKE)
                        && FilterOperatorEnum.LIKE.getValue()
                                .equalsIgnoreCase(fieldExpression.getOperator())) {
                    Map<String, String> replaceMap = new HashMap<>();
                    String preValue = fieldExpression.getFieldValue().toString();
                    String curValue = queryFilter.getValue().toString();
                    if (preValue.startsWith("%")) {
                        curValue = "%" + curValue;
                    }
                    if (preValue.endsWith("%")) {
                        curValue = curValue + "%";
                    }
                    replaceMap.put(preValue, curValue);
                    filedNameToValueMap.put(fieldExpression.getFieldName(), replaceMap);
                    break;
                }
            }
        }
        parseInfo.setDateInfo(queryData.getDateInfo());
        return removeFieldNames;
    }

    private <T extends ComparisonOperator> void addTimeFilters(String date, T comparisonExpression,
            List<Expression> addConditions, SchemaElement partitionDimension) {
        Column column = new Column(partitionDimension.getName());
        StringValue stringValue = new StringValue(date);
        comparisonExpression.setLeftExpression(column);
        comparisonExpression.setRightExpression(stringValue);
        addConditions.add(comparisonExpression);
    }

    private Set<String> updateFilters(List<FieldExpression> fieldExpressionList,
            Set<QueryFilter> metricFilters, Set<QueryFilter> contextMetricFilters,
            List<Expression> addConditions) {
        Set<String> removeFieldNames = new HashSet<>();
        if (CollectionUtils.isEmpty(metricFilters)) {
            return removeFieldNames;
        }

        for (QueryFilter dslQueryFilter : metricFilters) {
            for (FieldExpression fieldExpression : fieldExpressionList) {
                if (fieldExpression.getFieldName() != null
                        && fieldExpression.getFieldName().contains(dslQueryFilter.getName())) {
                    removeFieldNames.add(dslQueryFilter.getName());
                    handleFilter(dslQueryFilter, contextMetricFilters, addConditions);
                    break;
                }
            }
        }
        return removeFieldNames;
    }

    private void handleFilter(QueryFilter dslQueryFilter, Set<QueryFilter> contextMetricFilters,
            List<Expression> addConditions) {
        FilterOperatorEnum operator = dslQueryFilter.getOperator();

        if (operator == FilterOperatorEnum.IN) {
            addWhereInFilters(dslQueryFilter, new InExpression(), contextMetricFilters,
                    addConditions);
        } else {
            ComparisonOperator expression = FilterOperatorEnum.createExpression(operator);
            if (Objects.nonNull(expression)) {
                addWhereFilters(dslQueryFilter, expression, contextMetricFilters, addConditions);
            }
        }
    }

    // add in condition to sql where condition
    private void addWhereInFilters(QueryFilter dslQueryFilter, InExpression inExpression,
            Set<QueryFilter> contextMetricFilters, List<Expression> addConditions) {
        Column column = new Column(dslQueryFilter.getName());
        ParenthesedExpressionList parenthesedExpressionList = new ParenthesedExpressionList<>();
        List<String> valueList =
                JsonUtil.toList(JsonUtil.toString(dslQueryFilter.getValue()), String.class);
        if (CollectionUtils.isEmpty(valueList)) {
            return;
        }
        valueList.forEach(o -> {
            StringValue stringValue = new StringValue(o);
            parenthesedExpressionList.add(stringValue);
        });
        inExpression.setLeftExpression(column);
        inExpression.setRightExpression(parenthesedExpressionList);
        addConditions.add(inExpression);
        contextMetricFilters.forEach(o -> {
            if (o.getName().equals(dslQueryFilter.getName())) {
                o.setValue(dslQueryFilter.getValue());
                o.setOperator(dslQueryFilter.getOperator());
            }
        });
    }

    // add where filter
    private void addWhereFilters(QueryFilter dslQueryFilter,
            ComparisonOperator comparisonExpression, Set<QueryFilter> contextMetricFilters,
            List<Expression> addConditions) {
        String columnName = dslQueryFilter.getName();
        if (StringUtils.isNotBlank(dslQueryFilter.getFunction())) {
            columnName = dslQueryFilter.getFunction() + "(" + dslQueryFilter.getName() + ")";
        }
        if (Objects.isNull(dslQueryFilter.getValue())) {
            return;
        }
        Column column = new Column(columnName);
        comparisonExpression.setLeftExpression(column);
        if (StringUtils.isNumeric(dslQueryFilter.getValue().toString())) {
            LongValue longValue =
                    new LongValue(Long.parseLong(dslQueryFilter.getValue().toString()));
            comparisonExpression.setRightExpression(longValue);
        } else {
            StringValue stringValue = new StringValue(dslQueryFilter.getValue().toString());
            comparisonExpression.setRightExpression(stringValue);
        }
        addConditions.add(comparisonExpression);
        contextMetricFilters.forEach(o -> {
            if (o.getName().equals(dslQueryFilter.getName())) {
                o.setValue(dslQueryFilter.getValue());
                o.setOperator(dslQueryFilter.getOperator());
            }
        });
    }

    private void mergeParseInfo(SemanticParseInfo parseInfo, ChatQueryDataReq queryData) {
        if (Objects.nonNull(queryData.getDateInfo())) {
            parseInfo.setDateInfo(queryData.getDateInfo());
        }
        if (LLMSqlQuery.QUERY_MODE.equals(parseInfo.getQueryMode())) {
            return;
        }
        if (!CollectionUtils.isEmpty(queryData.getDimensions())) {
            parseInfo.setDimensions(queryData.getDimensions());
        }
        if (!CollectionUtils.isEmpty(queryData.getMetrics())) {
            parseInfo.setMetrics(queryData.getMetrics());
        }
        if (!CollectionUtils.isEmpty(queryData.getDimensionFilters())) {
            parseInfo.setDimensionFilters(queryData.getDimensionFilters());
        }
        if (!CollectionUtils.isEmpty(queryData.getMetricFilters())) {
            parseInfo.setMetricFilters(queryData.getMetricFilters());
        }

        parseInfo.setSqlInfo(new SqlInfo());
    }

    private void validFilter(Set<QueryFilter> filters) {
        Iterator<QueryFilter> iterator = filters.iterator();
        while (iterator.hasNext()) {
            QueryFilter queryFilter = iterator.next();
            Object queryFilterValue = queryFilter.getValue();
            if (Objects.isNull(queryFilterValue)) {
                iterator.remove();
                continue;
            }
            List<String> collection = new ArrayList<>();
            if (queryFilterValue instanceof List) {
                collection.addAll((List) queryFilterValue);
            } else if (queryFilterValue instanceof String) {
                collection.add((String) queryFilterValue);
            }
            if (FilterOperatorEnum.IN.equals(queryFilter.getOperator())
                    && CollectionUtils.isEmpty(collection)) {
                iterator.remove();
            }
        }
    }

    @Override
    public Object queryDimensionValue(DimensionValueReq dimensionValueReq, User user) {
        Integer agentId = dimensionValueReq.getAgentId();
        Agent agent = agentService.getAgent(agentId);
        dimensionValueReq.setDataSetIds(agent.getDataSetIds());
        return semanticLayerService.queryDimensionValue(dimensionValueReq, user);
    }

   /* @Override
    public List<ChatPaseAndExecuteResp> parseAndExecuteEncapsulation(
            List<ChatPaseAndExecuteReq> chatPaseAndExecuteReqList, User user) {

        // List<ChatPaseAndExecuteResp> chatPaseAndExecuteRespList = new ArrayList<>();
        ExecutorService executor = Executors.newFixedThreadPool(7);
        List<CompletableFuture<ChatPaseAndExecuteResp>> futures = new ArrayList<>();
        List<DictDO> dictDOS = dictService.getDictDOList();
        dictDOS = dictDOS.stream()
                .filter(dictDO -> dictDO.getType().equalsIgnoreCase("queyChatAgent"))
                .collect(Collectors.toList());
        for (ChatPaseAndExecuteReq chatPaseAndExecuteReq : chatPaseAndExecuteReqList) {
            List<DictDO> finalDictDOS = dictDOS;
            CompletableFuture<ChatPaseAndExecuteResp> future = CompletableFuture.supplyAsync(() -> {
                ChatPaseAndExecuteResp chatPaseAndExecuteResp = new ChatPaseAndExecuteResp();
                chatPaseAndExecuteResp.setTheme(chatPaseAndExecuteReq.getTheme());
                chatPaseAndExecuteResp.setQuery(chatPaseAndExecuteReq.getQuery());
                ChatParseReq chatParseReq = new ChatParseReq();
                chatParseReq.setUser(user);
                chatParseReq.setQueryText(chatPaseAndExecuteReq.getQuery());
                Optional<DictDO> dictDOOption = finalDictDOS.stream().filter(
                        e -> e.getLabel().equalsIgnoreCase(chatPaseAndExecuteReq.getTheme()))
                        .findFirst();
                if (!dictDOOption.isPresent()) {
                    chatPaseAndExecuteResp.setQueryState(QueryState.INVALID);
                    chatPaseAndExecuteResp.setErrorMsg("未找到该主题的助理配置");
                    // chatPaseAndExecuteRespList.add(chatPaseAndExecuteResp);
                    return chatPaseAndExecuteResp;
                }
                chatParseReq.setAgentId(Integer.parseInt(dictDOOption.get().getValue()));
                List<ChatDO> chaDos = chatManageService.getAll(user.getName(),
                        Integer.parseInt(dictDOOption.get().getValue()));
                if (!CollectionUtils.isEmpty(chaDos)) {
                    Long chatId = chaDos.get(0).getChatId();
                    chatParseReq.setChatId(Integer.parseInt(chatId.toString()));
                } else {
                    Long chatId = chatManageService.addChat(user, "新问答对话",
                            Integer.parseInt(dictDOOption.get().getValue()));
                    chatParseReq.setChatId(Integer.parseInt(chatId.toString()));
                }
                List<SearchResult> searchResults = search(chatParseReq);
               if(searchResults!=null&&searchResults.size()==1&&searchResults.get(0).isComplete()){
                   chatParseReq.setDataSetId(searchResults.get(0).getDataSetId());
               }
                QueryResult queryResult = parseAndExecute(chatParseReq);
                if (Objects.nonNull(queryResult)) {
                    try {
                        BeanUtils.copyProperties(chatPaseAndExecuteResp, queryResult);
                    } catch (IllegalAccessException e) {
                        chatPaseAndExecuteResp.setQueryState(QueryState.INVALID);
                        chatPaseAndExecuteResp.setErrorMsg("查询失败");
                        e.printStackTrace();
                    } catch (InvocationTargetException e) {
                        chatPaseAndExecuteResp.setQueryState(QueryState.INVALID);
                        chatPaseAndExecuteResp.setErrorMsg("查询失败");
                        e.printStackTrace();
                    }
                }
                return chatPaseAndExecuteResp;
            }, executor);
            futures.add(future);
        }


        CompletableFuture<Void> allFutures =
                CompletableFuture.allOf(futures.toArray(new CompletableFuture[0]));
        // 阻塞等待所有任务结束
        allFutures.join();
        List<ChatPaseAndExecuteResp> results = futures.stream().map(CompletableFuture::join) // 直接
                                                                                             // join
                                                                                             // 获取结果
                .collect(Collectors.toList());
        // chatPaseAndExecuteRespList.addAll(results);
        return results;
    }*/


    @Override
    public List<ChatPaseAndExecuteResp> parseAndExecuteEncapsulation(
            List<ChatPaseAndExecuteReq> chatPaseAndExecuteReqList, User user) {

        List<DictDO> dictDOS = dictService.getDictDOList();
        dictDOS = dictDOS.stream()
                .filter(dictDO -> dictDO.getType().equalsIgnoreCase("queyChatAgent"))
                .collect(Collectors.toList());
       ExecutorService executor = Executors.newFixedThreadPool(
                Math.min(chatPaseAndExecuteReqList.size(), 7));
        try {
            List<DictDO> finalDictDOS = dictDOS;
            return chatPaseAndExecuteReqList.stream().map(req ->
                            CompletableFuture.supplyAsync(() -> processSingleRequest(req, finalDictDOS, user), executor))
                    .collect(Collectors.collectingAndThen(Collectors.toList(), futures -> {
                        CompletableFuture.allOf(futures.toArray(new CompletableFuture[0])).join();
                        return futures.stream().map(CompletableFuture::join)
                                .collect(Collectors.toList());
                    }));
        } finally {
            executor.shutdown();
        }
       /* List<ChatPaseAndExecuteResp> respList = new ArrayList<>();
        for (ChatPaseAndExecuteReq req : chatPaseAndExecuteReqList){
            ChatPaseAndExecuteResp resp = processSingleRequest(req, dictDOS, user);
            respList.add(resp);
         }
        return respList;*/
    }

    private ChatPaseAndExecuteResp processSingleRequest(
            ChatPaseAndExecuteReq req, List<DictDO> dictDOS, User user) {
        ChatPaseAndExecuteResp resp = new ChatPaseAndExecuteResp();
        resp.setTheme(req.getTheme());
        resp.setQuery(req.getQuery());

        ChatParseReq chatParseReq = new ChatParseReq();
        chatParseReq.setUser(user);
        chatParseReq.setQueryText(req.getQuery());

        Optional<DictDO> dictDOOption = dictDOS.stream()
                .filter(e -> e.getLabel().equalsIgnoreCase(req.getTheme()))
                .findFirst();
        if (!dictDOOption.isPresent()) {
            resp.setQueryState(QueryState.INVALID);
            resp.setErrorMsg("未找到该主题的助理配置");
            return resp;
        }

        Integer agentId = Integer.parseInt(dictDOOption.get().getValue());
        chatParseReq.setAgentId(agentId);
        chatParseReq.setAgentVersion(req.getAgentVersion());
        Long chatId = chatManageService.addChat(user, req.getTheme() != null ? req.getTheme() : "问答对话", agentId);
        chatParseReq.setChatId(Integer.parseInt(chatId.toString()));

        List<SearchResult> searchResults = search(chatParseReq);
        if (searchResults != null && searchResults.size() == 1 && searchResults.get(0).isComplete()) {
            chatParseReq.setDataSetId(searchResults.get(0).getDataSetId());
        }

        QueryResult queryResult = parseAndExecute(chatParseReq);
        if (Objects.nonNull(queryResult)) {
            try {
                BeanUtils.copyProperties(resp, queryResult);
            } catch (IllegalAccessException | InvocationTargetException e) {
                resp.setQueryState(QueryState.INVALID);
                resp.setErrorMsg("查询失败");
                log.error("parseAndExecuteEncapsulation copyProperties error, query={}", req.getQuery(), e);
            }
        }
        return resp;
    }

    private synchronized Integer getOrCreateChatId(User user, Integer agentId) {
        List<ChatDO> chaDos = chatManageService.getAll(user.getName(), agentId);
        if (!CollectionUtils.isEmpty(chaDos)) {
            return Integer.parseInt(chaDos.get(0).getChatId().toString());
        }
        Long chatId = chatManageService.addChat(user, "新问答对话", agentId);
        return Integer.parseInt(chatId.toString());
    }

    public void saveQueryResult(ChatExecuteReq chatExecuteReq, QueryResult queryResult) {
        // The history record only retains the query result of the first parse
        if (chatExecuteReq.isDecompositionChild() || chatExecuteReq.getParseId() > 1) {
            return;
        }
        chatManageService.saveQueryResult(chatExecuteReq, queryResult);
    }


    @Override
    public QueryResult executeNoLimit(Long queryId) {
        return executeNoLimit(queryId, User.getDefaultUser());
    }

    @Override
    public QueryResult executeNoLimit(Long queryId, User user) {
        return executeNoLimit(queryId, user, null);
    }

    @Override
    public QueryResult executeNoLimit(Long queryId, User user, Integer parseId) {
        ChatQueryDO chatQueryDO = chatManageService.getChatQueryDO(queryId);
        if(chatQueryDO==null){
            return null;
        }
        ChatExecuteReq chatExecuteReq = new ChatExecuteReq();
        chatExecuteReq.setChatId(Integer.parseInt(String.valueOf(chatQueryDO.getChatId())));
        chatExecuteReq.setQueryId(queryId);
        chatExecuteReq.setQueryText(chatQueryDO.getQueryText());
        chatExecuteReq.setAgentId(chatQueryDO.getAgentId());
        chatExecuteReq.setParseId(parseId != null ? parseId : 1);
        chatExecuteReq.setUser(user != null ? user : User.getDefaultUser());
        QueryResult queryResult = new QueryResult();
        ExecuteContext executeContext = buildExecuteContext(chatExecuteReq);
        executeContext.setIsLimit(false);
        //根据不同的模式，选择不同的执行类
        for (ChatQueryExecutor chatQueryExecutor : chatQueryExecutors) {
            if (chatQueryExecutor.accept(executeContext)) {
                queryResult = chatQueryExecutor.execute(executeContext);
                if (queryResult != null) {
                    break;
                }
            }
        }

        executeContext.setResponse(queryResult);
        if (queryResult != null) {
            completeQueryColumnUnits(queryResult, executeContext.getAgent());
            for (ExecuteResultProcessor processor : executeResultProcessors) {
                if (processor.accept(executeContext)) {
                    processor.process(executeContext);
                }
            }
           // saveQueryResult(chatExecuteReq, queryResult);
        }

        return queryResult;

    }

    @Override
    public void exportExcel(Long queryId,QueryResult queryResult, HttpServletResponse response){
        if (queryResult == null) {
            try {
                response.setContentType("text/plain;charset=UTF-8");
                response.getWriter().write("查询结果不存在，queryId: " + queryId);
            } catch (Exception e) {
                log.error("写入错误信息失败", e);
            }
            return;
        }
        // 2. 执行导出
        exportService.exportQueryResult(queryResult, response);
    }
}
