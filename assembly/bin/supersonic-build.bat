@echo off
setlocal enabledelayedexpansion
chcp 65001

rem P7 legacy decommission (2026-12-28): buildWebapp (legacy supersonic-fe) and the
rem webapp/ packaging section are removed; the only frontend artifact is the
rem new console (console-dist -> conf/webapp-next/).

set "sbinDir=%~dp0"
call %sbinDir%/supersonic-common.bat %*

set "service=%~1"

cd %projectDir%
if "%service%"=="" (
    set service=%standalone_service%
)

call mvn help:evaluate -Dexpression=project.version > temp.txt
for /f "delims=" %%i in (temp.txt) do (
    set line=%%i
    if not "!line:~0,1!"=="[" (
        set MVN_VERSION=!line!
    )
)
del temp.txt
cd %baseDir%

call :buildJavaService
IF ERRORLEVEL 1 EXIT /B 1
call :buildConsole
IF ERRORLEVEL 1 EXIT /B 1
call :packageRelease
IF ERRORLEVEL 1 EXIT /B 1
goto :EOF


:buildJavaService
   set "model_name=%service%"
   echo "starting building supersonic-%model_name% service"
   call mvn -f %projectDir% clean package -DskipTests -Dspotless.skip=true
   IF ERRORLEVEL 1 (
      ECHO Failed to build backend Java modules.
      ECHO Please check Maven and Java versions are compatible.
      ECHO Current Java: %JAVA_HOME%
      ECHO Current Maven: %MAVEN_HOME%
      EXIT /B 1
   )
   
   REM extract and copy files to deployment directory
   cd %projectDir%\launchers\%model_name%\target
   if exist "launchers-%model_name%-%MVN_VERSION%-bin.tar.gz" (
       echo "Extracting launchers-%model_name%-%MVN_VERSION%-bin.tar.gz..."
       tar -xf "launchers-%model_name%-%MVN_VERSION%-bin.tar.gz"
       if exist "launchers-%model_name%-%MVN_VERSION%" (
           echo "Copying files to deployment directory..."
           xcopy /E /Y "launchers-%model_name%-%MVN_VERSION%\*" "%buildDir%\supersonic-%model_name%-%MVN_VERSION%\"
       )
   )
   
   copy /y %projectDir%\launchers\%model_name%\target\*.tar.gz %buildDir%\
   echo "finished building supersonic-%model_name% service"
   cd %baseDir%
   goto :EOF


:buildConsole
   echo "starting building supersonic console (webapp-next)"
   cd %projectDir%\webapp
   call start-console-prod.bat
   IF ERRORLEVEL 1 (
        ECHO Failed to build console webapp.
        EXIT /B 1
   )
   if exist "%buildDir%\console-dist" rmdir /s /q "%buildDir%\console-dist"
   xcopy /E /I /Y "apps\console\dist" "%buildDir%\console-dist"
   echo "finished building supersonic console"
   goto :EOF


:packageRelease
   set "model_name=%service%"
   set "release_dir=supersonic-%model_name%-%MVN_VERSION%"
   set "service_name=launchers-%model_name%-%MVN_VERSION%"
   echo "starting packaging supersonic release"
   cd %buildDir%
   if exist %release_dir% rmdir /s /q %release_dir%
   if exist %release_dir%.zip del %release_dir%.zip
   
   rem check if release directory already exists from buildJavaService
   if exist %release_dir% (
       echo "Release directory already prepared by buildJavaService"
   ) else (
       mkdir %release_dir%
       
       rem package java service
       tar xvf %service_name%-bin.tar.gz 2>nul
       if errorlevel 1 (
           echo "Warning: tar command failed, trying PowerShell extraction..."
           powershell -Command "Expand-Archive -Path '%service_name%-bin.tar.gz' -DestinationPath '.' -Force"
       )
       for /d %%D in ("%service_name%\*") do (
           move "%%D" "%release_dir%"
       )
       rmdir /s /q %service_name% 2>nul
   )
   
   rem P7: webapp-next 落位 conf/webapp-next——daemon.sh（Linux）classpath 仅 conf+lib，
   rem release 根落位下起服后无法以 classpath:/webapp-next/ 供站；bat/sh 两套 classpath 均含 conf
   if not exist "console-dist\index.html" (
       echo "Error: console-dist\index.html is missing, aborting release packaging."
       exit /b 1
   )
   if not exist "%release_dir%\conf" (
       echo "Error: %release_dir%\conf not found, cannot place webapp-next into conf/."
       exit /b 1
   )
   move console-dist "%release_dir%\conf\webapp-next"
   if errorlevel 1 (
       echo "Error: failed to move console-dist into %release_dir%\conf\webapp-next."
       exit /b 1
   )
   
   rem verify deployment structure
   if exist "%release_dir%\lib\launchers-%model_name%-%MVN_VERSION%.jar" (
       echo "Deployment structure verified successfully"
   ) else (
       echo "Warning: Main jar file not found in deployment structure"
       echo "Expected: %release_dir%\lib\launchers-%model_name%-%MVN_VERSION%.jar"
   )
   
   rem generate zip file（P7: zip 失败必须中止，防后续删中间物后静默丢产物）
   powershell -Command "Compress-Archive -Path '%release_dir%' -DestinationPath '%release_dir%.zip' -Force"
   if errorlevel 1 (
       echo "Failed to compress release package."
       exit /b 1
   )
   echo "Successfully created release package: %release_dir%.zip"
   
   del %service_name%-bin.tar.gz 2>nul
   echo "finished packaging supersonic release"
   goto :EOF

endlocal