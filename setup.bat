@echo off
chcp 65001 > nul
echo 🚀 优化版手动分块合并工具 - 快速启动
echo.

echo 📦 正在检查Python环境...
python --version >nul 2>&1
if errorlevel 1 (
    echo ❌ 错误: 未找到Python环境
    echo 请先安装Python 3.7+
    pause
    exit /b 1
)

echo ✅ Python环境检查通过

echo.
echo 📥 正在安装依赖包...
pip install -r requirements.txt

if errorlevel 1 (
    echo ❌ 依赖安装失败，请检查网络连接或Python环境
    pause
    exit /b 1
)

echo ✅ 依赖安装完成

echo.
echo 🎯 工具已准备就绪！
echo.
echo 📋 常用命令:
echo    分割音频: python manual_chunk_merge_optimized.py split "音频文件.wav"
echo    合并字幕: python manual_chunk_merge_optimized.py merge "chunks目录"
echo    查看帮助: python manual_chunk_merge_optimized.py --help
echo.
echo 📖 详细说明请查看 README.md

pause