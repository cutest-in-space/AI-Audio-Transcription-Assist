@echo off
setlocal
echo ========================================
echo Start Audio Processor backend and frontend
echo ========================================

REM Set working directory to script location
cd /d "%~dp0"

REM Optional: Enable GPU VAD (Silero VAD via onnxruntime)
REM Set to "cuda" to use GPU, or "cpu" to force CPU
set "JPTR_VAD_PROVIDER=cpu"

REM Check Python
echo Checking Python...
python --version >nul 2>&1
if errorlevel 1 (
    echo ERROR: Python not found
    echo Please install Python 3.7+
    pause
    exit /b 1
)
echo Python OK

REM Check Node.js
echo Checking Node.js...
node --version >nul 2>&1
if errorlevel 1 (
    echo ERROR: Node.js not found
    echo Please install Node.js 18+
    pause
    exit /b 1
)
echo Node.js OK

REM Check package manager (prefer pnpm, fallback to npm)
echo Checking package manager...
where pnpm >nul 2>&1
if errorlevel 1 (
    echo pnpm not found, using npm
    set "PKG_MANAGER=npm"
    set "PKG_INSTALL=npm install"
    set "PKG_DEV=npm run dev"
) else (
    for /f "delims=" %%V in ('pnpm --version 2^>nul') do set "PNPM_VER=%%V"
    echo Using pnpm (%PNPM_VER%)
    set "PKG_MANAGER=pnpm"
    set "PKG_INSTALL=pnpm install"
    set "PKG_DEV=pnpm run dev"
)

echo.
echo 1) Install backend dependencies...
set PYTHONUTF8=1
set PYTHONIOENCODING=utf-8
python -X utf8 -m pip install -r requirements-api.txt
if errorlevel 1 (
    echo Backend dependency installation failed
    pause
    exit /b 1
)

REM If GPU VAD requested, ensure onnxruntime-gpu is installed
if /I "%JPTR_VAD_PROVIDER%"=="cuda" (
    echo Enabling GPU VAD: installing/ensuring onnxruntime-gpu...
    python -X utf8 -m pip install --upgrade onnxruntime-gpu
)

echo.
echo 2) Install frontend dependencies...
if not exist "audio-processor-frontend" (
    echo ERROR: Frontend directory not found
    pause
    exit /b 1
)
cd audio-processor-frontend
call %PKG_INSTALL%
if errorlevel 1 (
    echo Frontend dependency installation failed
    cd ..
    pause
    exit /b 1
)
cd ..

echo.
echo 3) Start backend API (port 5000)...
start "Backend API" /D "%~dp0" cmd /k "echo [Backend] Working dir: %CD% & python --version & echo JPTR_VAD_PROVIDER=%JPTR_VAD_PROVIDER% & echo Starting Flask... & python app.py"

echo.
echo 4) Wait for backend to be ready...
timeout /t 5 /nobreak >nul

echo.
echo 5) Start frontend (port 3000)...
cd audio-processor-frontend
start "Frontend App" /D "%~dp0\audio-processor-frontend" cmd /k "echo [Frontend] Working dir: %CD% & where pnpm 2>nul || where npm & echo Starting dev server... & %PKG_DEV%"
cd ..

echo.
echo ========================================
echo Services started
echo.
echo Backend API: http://localhost:5000
echo Frontend App: http://localhost:3000
echo.
echo Open http://localhost:3000 in your browser
echo ========================================
echo.
echo Press any key to close this window...
pause >nul