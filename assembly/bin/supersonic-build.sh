#!/usr/bin/env bash
# P7 旧版下线（2026-12-28）：buildWebapp（旧 supersonic-fe 前端）与发布包内 webapp/
# 打包段已删除，前端产物仅保留新控制台 console-dist → webapp-next/。

sbinDir=$(cd "$(dirname "$0")"; pwd)
chmod +x $sbinDir/supersonic-common.sh
source $sbinDir/supersonic-common.sh
cd $projectDir

MVN_VERSION=$(mvn help:evaluate -Dexpression=project.version -q -DforceStdout | grep -v '^\[' | sed -n '/^[0-9]/p')
if [ -z "$MVN_VERSION" ]; then
  echo "Failed to retrieve Maven project version."
  exit 1
fi
echo "Maven project version: $MVN_VERSION"

cd $baseDir
service=$1
if [ -z "$service"  ]; then
  service=${STANDALONE_SERVICE}
fi

function buildJavaService {
  model_name=$1
  echo "starting building supersonic-${model_name} service"
  mvn -f $projectDir clean package -DskipTests -Dspotless.skip=true
  if [ $? -ne 0 ]; then
      echo "Failed to build backend Java modules."
      exit 1
  fi
  cp $projectDir/launchers/${model_name}/target/*.tar.gz ${buildDir}/
  echo "finished building supersonic-${model_name} service"
}

function buildConsole {
  echo "starting building supersonic console (webapp-next)"
  chmod +x $projectDir/webapp/start-console-prod.sh
  cd $projectDir/webapp
  sh ./start-console-prod.sh
  # check build result
  if [ $? -ne 0 ]; then
      echo "Failed to build console webapp."
      exit 1
  fi
  rm -rf ${buildDir}/console-dist
  cp -r ./apps/console/dist ${buildDir}/console-dist
  echo "finished building supersonic console"
}

function packageRelease {
  model_name=$1
  release_dir=supersonic-${model_name}-${MVN_VERSION}
  service_name=launchers-${model_name}-${MVN_VERSION}
  echo "starting packaging supersonic release"
  cd $buildDir
  [ -d "$release_dir" ] && rm -rf "$release_dir"
  [ -f "$release_dir.zip" ] && rm -f "$release_dir.zip"
  mkdir $release_dir
  # package java service
  tar xvf $service_name-bin.tar.gz
  # package new console（webapp-next）——P7 起落位 conf/webapp-next：
  # daemon.sh classpath 只含 conf+lib、daemon.bat 含 conf，两侧都能以 classpath:/webapp-next/ 读到
  if [ ! -f console-dist/index.html ]; then
    echo "Failed to package release: console-dist/index.html is missing."
    exit 1
  fi
  mv console-dist $service_name/conf/webapp-next
  mv $service_name/* $release_dir/
  # generate zip file
  zip -r $release_dir.zip $release_dir || { echo "Failed to zip release."; exit 1; }
  # delete intermediate files
  rm $service_name-bin.tar.gz
  rm -rf $service_name $release_dir
  echo "finished packaging supersonic release"
}

#1. build backend services
buildJavaService $service
buildConsole
packageRelease $service
