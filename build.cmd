@echo off
setlocal
pushd "%~dp0"

if not exist "node_modules" (
  echo Dependencies are not installed. Run "npm ci" ^(or "npm install"^) first. 1>&2
  popd
  exit /b 1
)

echo Building Takeproof packages, bridge bundles, and web interface...
call npm.cmd run build
if errorlevel 1 (
  set "EXIT_CODE=%ERRORLEVEL%"
  popd
  exit /b %EXIT_CODE%
)

echo Packaging Takeproof tarball into dist\...
call npm.cmd run package
if errorlevel 1 (
  set "EXIT_CODE=%ERRORLEVEL%"
  popd
  exit /b %EXIT_CODE%
)

echo Done. Package generated in dist\.
popd
exit /b 0
