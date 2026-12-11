package com.tencent.supersonic.advice;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.servlet.resource.NoResourceFoundException;

import com.tencent.supersonic.common.pojo.ResultData;
import com.tencent.supersonic.common.pojo.enums.ReturnCode;
import com.tencent.supersonic.common.pojo.exception.AccessException;
import com.tencent.supersonic.common.pojo.exception.CommonException;
import com.tencent.supersonic.common.pojo.exception.InvalidArgumentException;
import com.tencent.supersonic.common.pojo.exception.InvalidPermissionException;

import jakarta.servlet.http.HttpServletRequest;
import lombok.extern.slf4j.Slf4j;

@Slf4j
@RestControllerAdvice
public class RestExceptionHandler {

    /** default global exception handler */
    @ExceptionHandler(Exception.class)
    @ResponseStatus(HttpStatus.OK)
    public ResultData<String> exception(Exception e, HttpServletRequest request) {
        log.error("unexpected system exception, uri: {}", request.getRequestURI(), e);
        return ResultData.fail(ReturnCode.SYSTEM_ERROR.getCode(), "system error, please contact admin");
    }

    @ExceptionHandler(AccessException.class)
    @ResponseStatus(HttpStatus.OK)
    public ResultData<String> accessException(AccessException e, HttpServletRequest request) {
        log.warn("access denied: {}, uri: {}", e.getMessage(), request.getRequestURI());
        return ResultData.fail(ReturnCode.ACCESS_ERROR.getCode(), e.getMessage());
    }

    @ExceptionHandler(InvalidPermissionException.class)
    @ResponseStatus(HttpStatus.OK)
    public ResultData<String> invalidPermissionException(InvalidPermissionException e, HttpServletRequest request) {
        log.warn("invalid permission: {}, uri: {}", e.getMessage(), request.getRequestURI());
        return ResultData.fail(ReturnCode.INVALID_PERMISSION.getCode(), e.getMessage());
    }

    @ExceptionHandler(InvalidArgumentException.class)
    @ResponseStatus(HttpStatus.OK)
    public ResultData<String> invalidArgumentException(InvalidArgumentException e, HttpServletRequest request) {
        log.warn("invalid argument: {}, uri: {}", e.getMessage(), request.getRequestURI());
        return ResultData.fail(ReturnCode.INVALID_REQUEST.getCode(), e.getMessage());
    }

    @ExceptionHandler(CommonException.class)
    @ResponseStatus(HttpStatus.OK)
    public ResultData<String> commonException(CommonException e, HttpServletRequest request) {
        log.error("business exception, code: {}, uri: {}", e.getCode(), request.getRequestURI(), e);
        return ResultData.fail(e.getCode(), e.getMessage());
    }

    /** static resource not found (e.g. favicon.ico, missing webapp assets) */
    @ExceptionHandler(NoResourceFoundException.class)
    public ResponseEntity<Void> noResourceFound(NoResourceFoundException e) {
        log.warn("static resource not found: {}", e.getResourcePath());
        return ResponseEntity.notFound().build();
    }
}