#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Flask API测试脚本
验证后端API各项功能是否正常
"""

import requests
import time
import json

def test_health_check():
    """测试健康检查API"""
    print("🧪 测试健康检查API...")
    try:
        response = requests.get("http://localhost:5000/api/health")
        if response.status_code == 200:
            data = response.json()
            print(f"  ✅ 健康检查通过: {data}")
            return True
        else:
            print(f"  ❌ 健康检查失败: {response.status_code}")
            return False
    except Exception as e:
        print(f"  ❌ 连接失败: {e}")
        return False

def test_list_chunks():
    """测试分块列表API"""
    print("\n🧪 测试分块列表API...")
    try:
        response = requests.get("http://localhost:5000/api/list-chunks")
        if response.status_code == 200:
            data = response.json()
            print(f"  ✅ 分块列表获取成功: 找到 {len(data.get('chunks_dirs', []))} 个目录")
            return True
        else:
            print(f"  ❌ 分块列表获取失败: {response.status_code}")
            return False
    except Exception as e:
        print(f"  ❌ 请求失败: {e}")
        return False

def test_api_cors():
    """测试CORS设置"""
    print("\n🧪 测试CORS设置...")
    try:
        response = requests.options("http://localhost:5000/api/health")
        cors_headers = {
            'Access-Control-Allow-Origin': response.headers.get('Access-Control-Allow-Origin'),
            'Access-Control-Allow-Methods': response.headers.get('Access-Control-Allow-Methods'),
        }
        print(f"  ✅ CORS头信息: {cors_headers}")
        return True
    except Exception as e:
        print(f"  ❌ CORS测试失败: {e}")
        return False

def wait_for_server(max_retries=10):
    """等待服务器启动"""
    print("⏳ 等待Flask服务器启动...")
    for i in range(max_retries):
        try:
            response = requests.get("http://localhost:5000/api/health", timeout=2)
            if response.status_code == 200:
                print("  ✅ 服务器已启动")
                return True
        except:
            pass
        print(f"  ⏳ 重试 {i+1}/{max_retries}...")
        time.sleep(2)
    
    print("  ❌ 服务器启动超时")
    return False

def main():
    """主测试函数"""
    print("🧪 Flask API功能测试")
    print("=" * 50)
    
    # 检查服务器是否运行
    if not wait_for_server():
        print("\n💡 提示：请先启动Flask服务器:")
        print("   python app.py")
        return
    
    tests = [
        ("健康检查", test_health_check),
        ("分块列表", test_list_chunks), 
        ("CORS设置", test_api_cors),
    ]
    
    passed = 0
    total = len(tests)
    
    for name, test_func in tests:
        try:
            if test_func():
                passed += 1
        except Exception as e:
            print(f"❌ {name} 测试异常: {e}")
    
    print("\n" + "=" * 50)
    print(f"📊 测试结果: {passed}/{total} 通过")
    
    if passed == total:
        print("🎉 所有API测试通过！后端服务正常运行。")
        print("\n💡 接下来可以:")
        print("   1. 启动前端: cd audio-processor-frontend && npm run dev")
        print("   2. 访问: http://localhost:3000")
    else:
        print("⚠️  部分测试失败，请检查服务器日志。")

if __name__ == '__main__':
    main()