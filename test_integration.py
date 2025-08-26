#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
系统集成测试脚本
验证前后端完整功能是否正常工作
"""

import requests
import time
import webbrowser
import subprocess
import json

def test_backend_api():
    """测试后端API功能"""
    print("🧪 测试后端API...")
    
    try:
        # 健康检查
        response = requests.get("http://localhost:5000/api/health", timeout=5)
        if response.status_code == 200:
            print("  ✅ 后端API健康检查通过")
            return True
        else:
            print(f"  ❌ 后端API响应异常: {response.status_code}")
            return False
    except Exception as e:
        print(f"  ❌ 后端API连接失败: {e}")
        return False

def test_frontend_proxy():
    """测试前端API代理"""
    print("\n🌐 测试前端API代理...")
    
    try:
        # 通过前端代理访问后端API
        response = requests.get("http://localhost:3000/api/health", timeout=10)
        if response.status_code == 200:
            print("  ✅ 前端API代理工作正常")
            return True
        else:
            print(f"  ❌ 前端API代理响应异常: {response.status_code}")
            return False
    except Exception as e:
        print(f"  ❌ 前端API代理连接失败: {e}")
        return False

def test_frontend_page():
    """测试前端页面"""
    print("\n📱 测试前端页面...")
    
    try:
        # 访问前端首页
        response = requests.get("http://localhost:3000", timeout=10)
        if response.status_code == 200:
            content = response.text.lower()
            if "audio processing" in content or "audio processor" in content or "音频处理" in content:
                print("  ✅ 前端页面加载成功")
                return True
            else:
                print("  ⚠️  前端页面加载但内容可能不正确")
                print(f"    页面长度: {len(response.text)} 字符")
                # 显示页面关键信息片段
                if "audio" in content:
                    print("    ✅ 包含 'audio' 关键词")
                    return True
                return False
        else:
            print(f"  ❌ 前端页面响应异常: {response.status_code}")
            return False
    except Exception as e:
        print(f"  ❌ 前端页面连接失败: {e}")
        return False

def check_services_running():
    """检查服务是否在运行"""
    print("🔍 检查服务运行状态...")
    
    services = [
        ("后端Flask", "http://localhost:5000/api/health"),
        ("前端Next.js", "http://localhost:3000")
    ]
    
    running_services = []
    
    for name, url in services:
        try:
            response = requests.get(url, timeout=3)
            if response.status_code == 200:
                print(f"  ✅ {name}: 运行中")
                running_services.append(name)
            else:
                print(f"  ❌ {name}: 响应异常 ({response.status_code})")
        except:
            print(f"  ❌ {name}: 未运行")
    
    return running_services

def open_browser():
    """打开浏览器访问应用"""
    print("\n🌐 打开浏览器...")
    try:
        webbrowser.open("http://localhost:3000")
        print("  ✅ 浏览器已打开，请查看应用界面")
        return True
    except Exception as e:
        print(f"  ❌ 无法打开浏览器: {e}")
        return False

def main():
    """主测试函数"""
    print("🧪 音频处理工具 - 系统集成测试")
    print("=" * 50)
    
    # 检查服务运行状态
    running_services = check_services_running()
    
    if len(running_services) < 2:
        print("\n❌ 服务未完全启动，请先运行:")
        print("   1. python app.py")
        print("   2. pnpm --dir audio-processor-frontend run dev")
        print("   或运行: start-services.bat")
        return
    
    # 运行功能测试
    tests = [
        ("后端API", test_backend_api),
        ("前端代理", test_frontend_proxy),
        ("前端页面", test_frontend_page),
    ]
    
    passed = 0
    total = len(tests)
    
    for name, test_func in tests:
        try:
            if test_func():
                passed += 1
            time.sleep(1)  # 稍微延迟避免请求过快
        except Exception as e:
            print(f"❌ {name} 测试异常: {e}")
    
    print("\n" + "=" * 50)
    print(f"📊 测试结果: {passed}/{total} 通过")
    
    if passed == total:
        print("🎉 所有测试通过！系统运行正常。")
        print("\n📋 系统信息:")
        print("   - 后端API: http://localhost:5000")
        print("   - 前端应用: http://localhost:3000")
        print("   - API代理: 正常工作")
        
        # 提示用户是否打开浏览器
        try:
            user_input = input("\n是否打开浏览器查看应用？(y/n): ").lower()
            if user_input in ['y', 'yes', '是', '']:
                open_browser()
        except KeyboardInterrupt:
            print("\n\n👋 测试结束")
        
    else:
        print("⚠️  部分测试失败，请检查服务状态。")
        print("\n🔧 调试建议:")
        print("   1. 检查Flask和Next.js服务是否正常运行")
        print("   2. 检查防火墙设置")
        print("   3. 查看服务器日志输出")

if __name__ == '__main__':
    main()