"use client"

import React, { useState, useEffect, useRef, useMemo } from "react"

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Progress } from "@/components/ui/progress"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Textarea } from "@/components/ui/textarea"
import { Upload, Download, Settings, FileAudio, FileText, Copy, Save, Edit3, FolderOpen, History, Trash2, Clock, CheckCircle } from "lucide-react"
import { useI18n } from "@/hooks/use-i18n"

interface ProcessingConfig {
  target_sr: number
  target_channels: number
  audio_format: string
  audio_bitrate: string
  max_chunk_duration_s: number
  min_silence_duration_ms: number
  enable_parallel: boolean
  max_workers: number
}

interface ChunkInfo {
  idx: number
  start_ms: number
  end_ms: number
  duration_ms: number
  file: string
  status: string
}

interface ProcessingResult {
  success: boolean
  message: string
  chunks?: ChunkInfo[]
  output_dir?: string
  merged_file?: string
  statistics?: {
    total_chunks: number
    processed_chunks: number
    missing_chunks: number
    total_subtitles: number
  }
}

interface PromptTemplate {
  id: string
  name: string
  content: string
  isDefault?: boolean
}

interface ChunkSRTData {
  [chunkId: string]: string
}

interface SRTSegment {
  start: number  // 开始时间（毫秒）
  end: number    // 结束时间（毫秒）
  text: string   // 字幕文本
}

interface SRTAnalysis {
  segments: SRTSegment[]
  totalDuration: number     // 音频总时长（毫秒）
  coveredDuration: number   // 已转录时长（毫秒）
  coveragePercent: number   // 覆盖率百分比
  gaps: Array<{start: number, end: number, duration: number}>  // 未转录间隙
  largeGaps: Array<{start: number, end: number, duration: number}>  // 大间隙（超过阈值）
}

interface HistoryProject {
  id: string                // 项目唯一ID
  name: string              // 项目名称
  sourceFile: string        // 原始文件名
  outputDir: string         // 输出目录路径
  createdAt: number         // 创建时间戳
  totalChunks: number       // 音频块总数
  processedChunks: number   // 已处理块数
  coveragePercent: number   // 平均覆盖率
  chunks?: ChunkInfo[]      // 音频块信息
  srtData?: ChunkSRTData    // SRT数据
  isValid: boolean          // 文件是否存在
}

export default function AudioProcessorPage() {
  const { t } = useI18n()
  const [activeTab, setActiveTab] = useState("split")
  const [audioFile, setAudioFile] = useState<File | null>(null)
  const [chunksDir, setChunksDir] = useState("")
  const [processing, setProcessing] = useState(false)
  const [progress, setProgress] = useState(0)
  const [result, setResult] = useState<ProcessingResult | null>(null)
  const [resultType, setResultType] = useState<'split' | 'merge' | 'manage' | null>(null)
  const [config, setConfig] = useState<ProcessingConfig>({
    target_sr: 16000,
    target_channels: 1,
    audio_format: "wav",
    audio_bitrate: "24k",
    max_chunk_duration_s: 180,
    min_silence_duration_ms: 1000,
    enable_parallel: true,
    max_workers: 4,
  })
  
  // 配置保存状态
  const [configSaving, setConfigSaving] = useState(false)
  const [configSaveMessage, setConfigSaveMessage] = useState<string>("")
  
  // 新增状态管理
  const [promptTemplates, setPromptTemplates] = useState<PromptTemplate[]>([])  // 初始为空，在useEffect中初始化
  const [selectedPrompt, setSelectedPrompt] = useState<string>("default")
  const [editingPrompt, setEditingPrompt] = useState<string | null>(null)
  const [newPromptName, setNewPromptName] = useState("")
  const [newPromptContent, setNewPromptContent] = useState("")
  const [chunkSRTData, setChunkSRTData] = useState<ChunkSRTData>({})
  const [currentChunkDir, setCurrentChunkDir] = useState<string | null>(null)
  const [srtAnalytics, setSrtAnalytics] = useState<{[chunkId: string]: SRTAnalysis}>({})
  const [gapThreshold, setGapThreshold] = useState<number>(30) // 默认30秒阈值
  const [statusText, setStatusText] = useState<string>("")
  const lastProgressRef = useRef<number>(0)
  
  // 时间轴显示控制 - 每个音频块独立管理
  const [timelineVisibility, setTimelineVisibility] = useState<{[chunkId: string]: boolean}>({})
  
  // 初始化时加载配置
  useEffect(() => {
    const loadConfig = async () => {
      try {
        const response = await fetch('/api/load-config')
        if (response.ok) {
          const data = await response.json()
          if (data.success && data.config) {
            setConfig(data.config)
            console.log('成功加载配置:', data.message)
          }
        } else {
          console.warn('配置加载失败:', response.statusText)
        }
      } catch (error) {
        console.error('配置加载异常:', error)
      }
    }
    
    loadConfig()
  }, [])
  
  // 初始化默认模板
  useEffect(() => {
    if (promptTemplates.length === 0) {
      setPromptTemplates([
        {
          id: "default",
          name: t('default_template_name'),
          content: t('default_template_content'),
          isDefault: true
        }
      ])
    }
  }, [t, promptTemplates.length])

  // 当语言切换时更新默认模板的名称和内容
  useEffect(() => {
    setPromptTemplates(prev => 
      prev.map(template => 
        template.isDefault 
          ? {
              ...template,
              name: t('default_template_name'),
              content: t('default_template_content')
            }
          : template
      )
    )
  }, [t])
  
  // 清理定时器
  useEffect(() => {
    return () => {
      if (autoSaveTimeoutRef.current) {
        clearTimeout(autoSaveTimeoutRef.current)
      }
    }
  }, [])
  
  // 加载时间轴显示状态从 localStorage
  useEffect(() => {
    try {
      const saved = localStorage.getItem('timelineVisibility')
      if (saved) {
        const parsed = JSON.parse(saved)
        setTimelineVisibility(parsed)
      }
    } catch (error) {
      console.warn('加载时间轴状态失败:', error)
    }
  }, [])
  
  // 保存时间轴显示状态到 localStorage
  useEffect(() => {
    try {
      localStorage.setItem('timelineVisibility', JSON.stringify(timelineVisibility))
    } catch (error) {
      console.warn('保存时间轴状态失败:', error)
    }
  }, [timelineVisibility])
  
  // 历史记录状态管理
  const [historyProjects, setHistoryProjects] = useState<HistoryProject[]>([])
  const [currentProject, setCurrentProject] = useState<HistoryProject | null>(null)
  const [loadingHistory, setLoadingHistory] = useState<boolean>(false)
  
  // 自动保存相关
  const autoSaveTimeoutRef = useRef<NodeJS.Timeout | null>(null)
  
  // 自动保存SRT数据到文件系统
  const autoSaveSRTData = async (chunkId: string, srtContent: string) => {
    if (!currentChunkDir) return
    
    try {
      console.log(`自动保存音频块 ${chunkId} 的SRT数据`)
      
      // 只保存当前修改的块
      const singleChunkData = { [chunkId]: srtContent }
      
      const response = await fetch("/api/save-srt-data", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          chunks_dir: currentChunkDir,
          srt_data: singleChunkData,
        }),
      })
      
      if (response.ok) {
        const result = await response.json()
        console.log(`音频块 ${chunkId} 自动保存成功:`, result.message)
      } else {
        console.warn(`音频块 ${chunkId} 自动保存失败:`, response.statusText)
      }
      
    } catch (error) {
      console.error(`音频块 ${chunkId} 自动保存异常:`, error)
    }
  }

  const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (file) {
      setAudioFile(file)
      setResult(null)
    }
  }

  const handleSplitAudio = async () => {
    if (!audioFile) return

    setProcessing(true)
    setProgress(0)
    lastProgressRef.current = 0
    setStatusText(t('uploading_preparing'))
    setResult(null)
    setResultType(null)

    const formData = new FormData()
    formData.append("audio", audioFile)
    formData.append("config", JSON.stringify(config))

    try {
      const response = await fetch("/api/split-audio", {
        method: "POST",
        body: formData,
      })

      if (!response.ok) {
        throw new Error(t('http_error_status', { status: response.status }))
      }

      const reader = response.body?.getReader()
      if (!reader) throw new Error(t('no_response_content'))
      let sseBuffer = ""
      const decoder = new TextDecoder()
      while (true) {
        const { done, value } = await reader.read()
        if (done) break

        sseBuffer += decoder.decode(value, { stream: true })
        // Next.js代理转换后的格式是纯JSON行，以\n分隔
        const lines = sseBuffer.split("\n")
        // 保留最后一个不完整行
        sseBuffer = lines.pop() || ""

        for (const line of lines) {
          const jsonStr = line.trim()
          if (!jsonStr) continue
          try {
            const data = JSON.parse(jsonStr)
            if (data.type === "progress") {
              const raw = Number(data.progress)
              let p = Number.isFinite(raw) ? raw : lastProgressRef.current
              if (p < lastProgressRef.current && p !== 100) {
                p = lastProgressRef.current
              }
              p = Math.max(0, Math.min(100, p))
              lastProgressRef.current = p
              setProgress(p)
              if (typeof data.message === 'string' && data.message.trim()) {
                setStatusText(data.message.trim())
              }
            } else if (data.type === "result") {
              setResult(data)
              setResultType('split')
              if (data.success && data.output_dir) {
                setCurrentChunkDir(data.output_dir)
                saveToHistory(data, audioFile.name)
              }
            }
          } catch {
            // 忽略无法解析的片段
          }
        }
      }
    } catch (error) {
      setResult({
        success: false,
        message: error instanceof Error ? error.message : "Unknown error occurred",
      })
    } finally {
      setProcessing(false)
    }
  }

  const handleMergeSRT = async () => {
    if (!chunksDir) return

    setProcessing(true)
    setProgress(0)
    setResult(null)
    setResultType(null)

    try {
      const response = await fetch("/api/merge-srt", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          chunks_dir: chunksDir,
          config,
        }),
      })

      if (!response.ok) {
        throw new Error(t('http_error_status', { status: response.status }))
      }

      const reader = response.body?.getReader()
      if (!reader) throw new Error(t('no_response_content'))

      while (true) {
        const { done, value } = await reader.read()
        if (done) break

        const chunk = new TextDecoder().decode(value)
        const lines = chunk.split("\n").filter((line) => line.trim())

        for (const line of lines) {
          try {
            const data = JSON.parse(line)
            if (data.type === "progress") {
              setProgress(data.progress)
            } else if (data.type === "result") {
              setResult(data)
            }
          } catch (e) {
            // Ignore malformed JSON
          }
        }
      }
    } catch (error) {
      setResult({
        success: false,
        message: error instanceof Error ? error.message : t('unknown_error'),
      })
    } finally {
      setProcessing(false)
    }
  }

  // 在音频块管理页面快速合并SRT的函数
  const handleQuickMergeSRT = async () => {
    if (!currentChunkDir) {
      alert(t('quick_merge_need_project'))
      return
    }

    // 检查是否有SRT数据
    const hasAnyData = Object.keys(chunkSRTData).some(key => chunkSRTData[key].trim())
    if (!hasAnyData) {
      alert(t('quick_merge_need_srt'))
      return
    }

    // 统计SRT数据
    const srtDataCount = Object.keys(chunkSRTData).filter(key => chunkSRTData[key].trim()).length
    const totalChunks = result?.chunks?.length || 0
    
    // 确认合并
    const confirmed = confirm(t('confirm_merge', { n: srtDataCount, m: totalChunks }))
    
    if (!confirmed) return

    setProcessing(true)
    setProgress(0)

    try {
      // 第一步：保存SRT数据到文件系统
      console.log('第一步：保存SRT数据到文件系统...')
      const saveResponse = await fetch("/api/save-srt-data", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          chunks_dir: currentChunkDir,
          srt_data: chunkSRTData,
        }),
      })

      if (!saveResponse.ok) {
        const errorData = await saveResponse.json().catch(() => ({}))
        throw new Error(t('save_srt_failed', { msg: (errorData as any).error || saveResponse.statusText }))
      }

      const saveResult = await saveResponse.json()
      console.log('SRT数据保存结果:', saveResult)
      
      if (!saveResult.success) {
        throw new Error(t('save_srt_failed', { msg: saveResult.message || t('unknown_error') }))
      }

      // 显示保存结果
      if (saveResult.errors && saveResult.errors.length > 0) {
        console.warn('保存过程中的警告:', saveResult.errors)
      }

      setProgress(25) // 保存完成，进度25%

      // 第二步：合并SRT文件
      console.log('第二步：合并SRT文件...')
      const mergeResponse = await fetch("/api/merge-srt", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          chunks_dir: currentChunkDir,
          config,
        }),
      })

      if (!mergeResponse.ok) {
        throw new Error(t('http_error_status', { status: mergeResponse.status }))
      }

      const reader = mergeResponse.body?.getReader()
      if (!reader) throw new Error(t('no_response_content'))

      let mergeResult = null

      while (true) {
        const { done, value } = await reader.read()
        if (done) break

        const chunk = new TextDecoder().decode(value)
        const lines = chunk.split("\n").filter((line) => line.trim())

        for (const line of lines) {
          try {
            const data = JSON.parse(line)
            if (data.type === "progress") {
              // 合并进度从25%开始到100%
              setProgress(25 + (data.progress * 0.75))
            } else if (data.type === "result") {
              mergeResult = data
            }
          } catch (e) {
            // Ignore malformed JSON
          }
        }
      }

      if (mergeResult?.success) {
        setProgress(100)
        
        // 设置合并结果到字幕合并页面的result状态中
        setResult(mergeResult)
        setResultType('merge')
        
        const message = t('merge_success_message', { saved: saveResult.saved_count, file: mergeResult.merged_file })
        alert(message)
        
        // 切换到字幕合并页面并设置目录
        setChunksDir(currentChunkDir)
        setActiveTab("merge")
      } else {
        alert(t('merge_failed', { msg: mergeResult?.message || 'Unknown' }))
      }
    } catch (error) {
      console.error('合并过程错误:', error)
      alert(t('merge_error', { msg: (error instanceof Error ? error.message : 'Unknown') }))
    } finally {
      setProcessing(false)
      setProgress(0)
    }
  }

  const downloadFile = async (filePath: string, fileName: string) => {
    try {
      const response = await fetch(`/api/download?file=${encodeURIComponent(filePath)}`)
      if (!response.ok) throw new Error(t('download_failed'))

      const blob = await response.blob()
      const url = window.URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = url
      a.download = fileName
      document.body.appendChild(a)
      a.click()
      window.URL.revokeObjectURL(url)
      document.body.removeChild(a)
    } catch (error) {
      console.error("下载错误:", error)
    }
  }

  // Prompt管理功能
  const savePrompt = () => {
    if (!newPromptName.trim() || !newPromptContent.trim()) return
    
    const newPrompt: PromptTemplate = {
      id: Date.now().toString(),
      name: newPromptName.trim(),
      content: newPromptContent.trim()
    }
    
    setPromptTemplates(prev => [...prev, newPrompt])
    setNewPromptName("")
    setNewPromptContent("")
  }

  const updatePrompt = (id: string, content: string) => {
    setPromptTemplates(prev => 
      prev.map(p => p.id === id ? { ...p, content } : p)
    )
    setEditingPrompt(null)
  }

  const deletePrompt = (id: string) => {
    if (promptTemplates.find(p => p.id === id)?.isDefault) return
    setPromptTemplates(prev => prev.filter(p => p.id !== id))
    if (selectedPrompt === id) {
      setSelectedPrompt("default")
    }
  }

  const copyPromptToClipboard = (content: string) => {
    navigator.clipboard.writeText(content)
  }

  // 配置保存功能
  const saveConfig = async () => {
    setConfigSaving(true)
    setConfigSaveMessage("")
    
    try {
      const response = await fetch('/api/save-config', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(config),
      })
      
      if (response.ok) {
        const result = await response.json()
        if (result.success) {
          setConfigSaveMessage(t('config_save_success'))
          console.log('配置保存成功:', result.message)
          
          // 3秒后清除成功消息
          setTimeout(() => {
            setConfigSaveMessage("")
          }, 3000)
        } else {
          setConfigSaveMessage(t('config_save_failed'))
        }
      } else {
        const errorData = await response.json().catch(() => ({}))
        setConfigSaveMessage(`${t('config_save_error_prefix')}${errorData.error || response.statusText}`)
      }
    } catch (error) {
      console.error('配置保存异常:', error)
      setConfigSaveMessage(t('config_save_exception'))
    } finally {
      setConfigSaving(false)
      
      // 5秒后自动清除错误消息
      setTimeout(() => {
        setConfigSaveMessage("")
      }, 5000)
    }
  }

  // SRT数据管理
  const updateChunkSRT = (chunkId: string, srtContent: string) => {
    setChunkSRTData(prev => {
      const newSRTData = {
        ...prev,
        [chunkId]: srtContent
      }
      
      // 自动保存到localStorage
      localStorage.setItem('chunkSRTData', JSON.stringify(newSRTData))
      
      // 更新当前项目的SRT数据
      if (currentProject) {
        setTimeout(() => {
          updateProjectSRTData(currentProject.id, newSRTData)
        }, 100) // 延迟100ms，防止频繁更新
      }
      
      return newSRTData
    })
    
    // 分析SRT内容
    if (srtContent.trim()) {
      const chunkInfo = result?.chunks?.find(c => c.idx.toString() === chunkId)
      if (chunkInfo) {
        const analysis = analyzeSRT(srtContent, chunkInfo.duration_ms)
        console.log(`音频块 ${chunkId} 分析结果:`, {
          总时长: analysis.totalDuration,
          已转录时长: analysis.coveredDuration,
          覆盖率: analysis.coveragePercent,
          字幕段数: analysis.segments.length,
          间隙数: analysis.gaps.length,
          大间隙数: analysis.largeGaps.length
        })
        setSrtAnalytics(prev => ({
          ...prev,
          [chunkId]: analysis
        }))
      }
    } else {
      // 清空分析结果
      console.log(`清空音频块 ${chunkId} 的分析结果`)
      setSrtAnalytics(prev => {
        const newAnalytics = { ...prev }
        delete newAnalytics[chunkId]
        return newAnalytics
      })
    }
    
    // 延迟保存到文件系统（在用户停止输入后2秒）
    if (autoSaveTimeoutRef.current) {
      clearTimeout(autoSaveTimeoutRef.current)
    }
    
    autoSaveTimeoutRef.current = setTimeout(() => {
      if (currentChunkDir) {
        autoSaveSRTData(chunkId, srtContent)
      }
    }, 2000) // 2秒延迟
  }

  // SRT解析函数
  const parseSRT = (srtContent: string): SRTSegment[] => {
    const segments: SRTSegment[] = []
    const blocks = srtContent.trim().split(/\n\s*\n/)
    
    for (const block of blocks) {
      const lines = block.trim().split('\n')
      if (lines.length < 3) continue
      
      const timeLine = lines[1]
      
      // 尝试匹配标准格式: 00:00:00,195 --> 00:00:02,285
      let timeMatch = timeLine.match(/(\d{2}):(\d{2}):(\d{2})[,\.](\d{3})\s*-->\s*(\d{2}):(\d{2}):(\d{2})[,\.](\d{3})/)
      
      if (timeMatch) {
        // 标准格式：HH:MM:SS,mmm
        const startTime = parseInt(timeMatch[1]) * 3600000 + parseInt(timeMatch[2]) * 60000 + parseInt(timeMatch[3]) * 1000 + parseInt(timeMatch[4])
        const endTime = parseInt(timeMatch[5]) * 3600000 + parseInt(timeMatch[6]) * 60000 + parseInt(timeMatch[7]) * 1000 + parseInt(timeMatch[8])
        const text = lines.slice(2).join('\n').trim()
        
        segments.push({ start: startTime, end: endTime, text })
      } else {
        // 尝试匹配AI输出格式: 00:00,195 --> 00:02,285 (没有小时)
        timeMatch = timeLine.match(/(\d{2}):(\d{2})[,\.](\d{3})\s*-->\s*(\d{2}):(\d{2})[,\.](\d{3})/)
        
        if (timeMatch) {
          // AI格式：MM:SS,mmm（当作分:秒处理）
          const startTime = parseInt(timeMatch[1]) * 60000 + parseInt(timeMatch[2]) * 1000 + parseInt(timeMatch[3])
          const endTime = parseInt(timeMatch[4]) * 60000 + parseInt(timeMatch[5]) * 1000 + parseInt(timeMatch[6])
          const text = lines.slice(2).join('\n').trim()
          
          segments.push({ start: startTime, end: endTime, text })
        } else {
          // 如果都不匹配，输出调试信息
          console.warn('无法解析时间格式:', timeLine)
        }
      }
    }
    
    return segments.sort((a, b) => a.start - b.start)
  }

  // SRT分析函数
  const analyzeSRT = (srtContent: string, totalDurationMs: number): SRTAnalysis => {
    // 检查是否是默认的占位符文本
    const defaultPlaceholderTexts = [
      '请在此粘贴AI生成的SRT字幕内容...',
      'Paste AI-generated SRT subtitle content here...'
    ];
    
    const isDefaultPlaceholder = defaultPlaceholderTexts.some(text => srtContent.trim().includes(text));
    
    if (isDefaultPlaceholder || !srtContent.trim() || totalDurationMs <= 0) {
      return {
        segments: [],
        totalDuration: totalDurationMs,
        coveredDuration: 0,
        coveragePercent: 0,
        gaps: [{ start: 0, end: totalDurationMs, duration: totalDurationMs }],
        largeGaps: totalDurationMs >= gapThreshold * 1000 ? 
                 [{ start: 0, end: totalDurationMs, duration: totalDurationMs }] : []
      }
    }
    
    const segments = parseSRT(srtContent)
    
    if (segments.length === 0) {
      return {
        segments: [],
        totalDuration: totalDurationMs,
        coveredDuration: 0,
        coveragePercent: 0,
        gaps: [{ start: 0, end: totalDurationMs, duration: totalDurationMs }],
        largeGaps: totalDurationMs >= gapThreshold * 1000 ? [{ start: 0, end: totalDurationMs, duration: totalDurationMs }] : []
      }
    }
    
    // 计算已转录时长
    let coveredDuration = 0
    for (const segment of segments) {
      coveredDuration += Math.max(0, segment.end - segment.start)
    }
    
    // 找出间隙
    const gaps: Array<{start: number, end: number, duration: number}> = []
    
    // 检查开头的间隙
    if (segments.length > 0 && segments[0].start > 0) {
      const gapDuration = segments[0].start
      gaps.push({
        start: 0,
        end: segments[0].start,
        duration: gapDuration
      })
    }
    
    // 检查中间的间隙
    for (let i = 0; i < segments.length - 1; i++) {
      const currentEnd = segments[i].end
      const nextStart = segments[i + 1].start
      
      if (nextStart > currentEnd) {
        const gapDuration = nextStart - currentEnd
        gaps.push({
          start: currentEnd,
          end: nextStart,
          duration: gapDuration
        })
      }
    }
    
    // 检查结尾的间隙
    if (segments.length > 0) {
      const lastSegment = segments[segments.length - 1]
      if (lastSegment.end < totalDurationMs) {
        const gapDuration = totalDurationMs - lastSegment.end
        gaps.push({
          start: lastSegment.end,
          end: totalDurationMs,
          duration: gapDuration
        })
      }
    }
    
    // 筛选大间隙
    const largeGaps = gaps.filter(gap => gap.duration >= gapThreshold * 1000)
    
    return {
      segments,
      totalDuration: totalDurationMs,
      coveredDuration,
      coveragePercent: totalDurationMs > 0 ? (coveredDuration / totalDurationMs) * 100 : 0,
      gaps,
      largeGaps
    }
  }
  
  // 当间隙阈值变化时，重新分析所有SRT
  useEffect(() => {
    if (result?.chunks && Object.keys(chunkSRTData).length > 0) {
      const newAnalytics: {[chunkId: string]: SRTAnalysis} = {}
      
      for (const [chunkId, srtContent] of Object.entries(chunkSRTData)) {
        if ((srtContent as string).trim()) {
          const chunkInfo = result.chunks.find(c => c.idx.toString() === chunkId)
          if (chunkInfo) {
            newAnalytics[chunkId] = analyzeSRT(srtContent as string, chunkInfo.duration_ms)
          }
        }
      }
      
      setSrtAnalytics(newAnalytics)
    }
  }, [gapThreshold, result?.chunks])

  // 加载SRT数据
  const loadSRTData = async (chunkDir: string) => {
    try {
      console.log(`开始加载SRT数据: ${chunkDir}`)
      
      const response = await fetch(`/api/load-srt-data?chunks_dir=${encodeURIComponent(chunkDir)}`)
      
      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}))
        console.warn(`加载SRT数据失败: ${(errorData as any).error || response.statusText}`)
        return
      }
      
      const apiResult = await response.json()
      console.log('SRT数据加载结果:', apiResult)
      
      if (apiResult.success && apiResult.srt_data) {
        // 合并加载的SRT数据和当前的SRT数据
        const mergedSRTData = {
          ...chunkSRTData,  // 保留当前的数据
          ...apiResult.srt_data  // 优先使用文件中的数据
        }
        
        setChunkSRTData(mergedSRTData)
        
        // 同时保存到localStorage
        localStorage.setItem('chunkSRTData', JSON.stringify(mergedSRTData))
        
        console.log(`成功加载 ${apiResult.loaded_count} 个SRT文件`)
        
        // 重新分析SRT数据 - 注意这里需要使用外层的result状态而不是API响应的result
        const newAnalytics: {[chunkId: string]: SRTAnalysis} = {}
        for (const [chunkId, srtContent] of Object.entries(mergedSRTData)) {
          if ((srtContent as string).trim()) {
            // 使用外层作用域的result状态变量来获取音频块信息
            const chunkInfo = result?.chunks?.find((c: any) => c.idx.toString() === chunkId)
            if (chunkInfo) {
              newAnalytics[chunkId] = analyzeSRT(srtContent as string, chunkInfo.duration_ms)
              console.log(`重新分析音频块 ${chunkId}:`, {
                总时长: chunkInfo.duration_ms,
                覆盖率: newAnalytics[chunkId].coveragePercent.toFixed(1) + '%',
                字幕段数: newAnalytics[chunkId].segments.length
              })
            } else {
              console.warn(`未找到音频块 ${chunkId} 的信息，无法分析SRT数据`)
            }
          }
        }
        setSrtAnalytics(newAnalytics)
        console.log(`重新分析完成，共分析了 ${Object.keys(newAnalytics).length} 个音频块的SRT数据`)
      }
      
    } catch (error) {
      console.error(`加载SRT数据异常: ${error}`)
    }
  }

  const saveAllSRTData = async () => {
    if (!currentChunkDir) {
      alert(t('no_current_project'))
      return
    }

    // 检查是否有SRT数据
    const hasAnyData = Object.keys(chunkSRTData).some(key => chunkSRTData[key].trim())
    if (!hasAnyData) {
      alert(t('no_srt_data_to_save'))
      return
    }

    try {
      // 保存到localStorage
      localStorage.setItem('chunkSRTData', JSON.stringify(chunkSRTData))
      localStorage.setItem('currentChunkDir', currentChunkDir || '')
      
      // 更新当前项目的SRT数据
      if (currentProject) {
        updateProjectSRTData(currentProject.id, chunkSRTData)
      }

      // 保存到文件系统
      const response = await fetch("/api/save-srt-data", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          chunks_dir: currentChunkDir,
          srt_data: chunkSRTData,
        }),
      })

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}))
        throw new Error(t('save_srt_failed', { msg: (errorData as any).error || response.statusText }))
      }

      const result = await response.json()
      console.log('SRT数据保存结果:', result)

      if (result.success) {
        alert(t('save_srt_success', { count: result.saved_count }))
      } else {
        alert(t('save_srt_failed', { msg: result.message || t('unknown_error') }))
      }
      
    } catch (error) {
      console.error('SRT数据保存失败:', error)
      alert(t('save_srt_failed', { msg: error instanceof Error ? error.message : t('unknown_error') }))
    }
  }

  // 保存到历史记录
  const saveToHistory = (resultData: ProcessingResult, fileName: string) => {
    if (!resultData.success || !resultData.output_dir || !resultData.chunks) {
      return
    }
    
    const projectId = Date.now().toString()
    const newProject: HistoryProject = {
      id: projectId,
      name: fileName.replace(/\.[^/.]+$/, ""), // 移除文件扩展名
      sourceFile: fileName,
      outputDir: resultData.output_dir,
      createdAt: Date.now(),
      totalChunks: resultData.chunks.length,
      processedChunks: 0,
      coveragePercent: 0,
      chunks: resultData.chunks,
      srtData: {},
      isValid: true
    }
    
    // 更新历史记录
    setHistoryProjects(prev => {
      const updated = [newProject, ...prev.slice(0, 19)] // 保持最近20个项目
      localStorage.setItem('historyProjects', JSON.stringify(updated))
      return updated
    })
    
    // 设置为当前项目
    setCurrentProject(newProject)
  }

  // 加载历史项目
  const loadHistoryProject = async (project: HistoryProject) => {
    setLoadingHistory(true)
    
    try {
      // 加载项目详细信息（包括chunks数据）
      const detailedProject = await loadProjectDetails(project)
      
      if (!detailedProject.isValid) {
        const errorMessage = t('project_file_corrupted')
        alert(errorMessage)
        
        // 更新历史记录中的项目状态
        setHistoryProjects(prev => {
          const updated = prev.map(p => 
            p.id === project.id ? { ...p, isValid: false } : p
          )
          localStorage.setItem('historyProjects', JSON.stringify(updated.filter(p => p.isValid)))
          return updated
        })
        
        return
      }
      
      // 设置当前项目数据
      setCurrentProject(detailedProject)
      setCurrentChunkDir(detailedProject.outputDir)
      setResult({
        success: true,
        message: `${t('project_loaded_message')}${detailedProject.name}`,
        chunks: detailedProject.chunks || [],
        output_dir: detailedProject.outputDir
      })
      setResultType('manage')
      
      // 加载保存的SRT数据
      if (detailedProject.srtData) {
        setChunkSRTData(detailedProject.srtData)
        
        // 重新分析SRT数据
        const newAnalytics: {[chunkId: string]: SRTAnalysis} = {}
        for (const [chunkId, srtContent] of Object.entries(detailedProject.srtData)) {
          if ((srtContent as string).trim() && detailedProject.chunks) {
            const chunkInfo = detailedProject.chunks.find(c => c.idx.toString() === chunkId)
            if (chunkInfo) {
              newAnalytics[chunkId] = analyzeSRT(srtContent as string, chunkInfo.duration_ms)
            }
          }
        }
        setSrtAnalytics(newAnalytics)
      } else {
        // 清空SRT数据以便重新加载
        setChunkSRTData({})
        setSrtAnalytics({})
      }
      
      // 自动从文件系统加载SRT数据
      await loadSRTData(detailedProject.outputDir)
      
      // 切换到音频块管理页面
      setActiveTab("manage")
      
      console.log(`已加载项目: ${detailedProject.name}, 音频块数: ${detailedProject.chunks?.length || 0}`)
      
    } catch (error) {
      console.error('加载历史项目失败:', error)
      alert(t('load_project_failed'))
    } finally {
      setLoadingHistory(false)
    }
  }

  // 检查项目有效性
  const checkProjectValidity = async (project: HistoryProject): Promise<{isValid: boolean, message?: string}> => {
    try {
      // 通过API检查目录是否存在
      const response = await fetch(`/api/check-directory?path=${encodeURIComponent(project.outputDir)}`)
      
      if (response.ok) {
        const data = await response.json()
        return {
          isValid: data.exists && data.valid,
          message: data.message
        }
      } else {
        const errorData = await response.json().catch(() => ({}))
        return {
          isValid: false,
          message: errorData.error || `${t('api_error_prefix')}${response.status}`
        }
      }
    } catch (error) {
      return {
        isValid: false,
        message: `${t('network_error_prefix')}${error instanceof Error ? error.message : t('unknown_error')}`
      }
    }
  }

  // 更新项目的SRT数据
  const updateProjectSRTData = (projectId: string, srtData: ChunkSRTData) => {
    setHistoryProjects(prev => {
      const updated = prev.map(project => {
        if (project.id === projectId) {
          // 计算处理进度
          const processedChunks = Object.keys(srtData).filter(key => srtData[key].trim()).length
          
          // 计算平均覆盖率
          let totalCoverage = 0
          let validAnalytics = 0
          Object.entries(srtAnalytics).forEach(([chunkId, analysis]) => {
            if (srtData[chunkId]?.trim()) {
              totalCoverage += analysis.coveragePercent
              validAnalytics++
            }
          })
          const averageCoverage = validAnalytics > 0 ? totalCoverage / validAnalytics : 0
          
          return {
            ...project,
            srtData,
            processedChunks,
            coveragePercent: averageCoverage
          }
        }
        return project
      })
      
      localStorage.setItem('historyProjects', JSON.stringify(updated))
      return updated
    })
  }

  // 创建更新所有项目有效性的函数 - 改为重新扫描文件系统
  const refreshAllProjectsValidity = async () => {
    setLoadingHistory(true)
    
    try {
      console.log('开始刷新项目列表...')
      
      // 1. 获取当前localStorage数据
      let localProjects: HistoryProject[] = []
      const savedHistory = localStorage.getItem('historyProjects')
      if (savedHistory) {
        try {
          localProjects = JSON.parse(savedHistory)
        } catch (error) {
          console.error('解析localStorage数据失败:', error)
        }
      }
      
      // 2. 重新扫描文件系统
      const fsProjects = await scanProjectsFromFilesystem()
      
      // 3. 合并数据
      const mergedProjects = mergeProjects(localProjects, fsProjects)
      
      // 4. 加载详细信息并验证所有项目的有效性
      const validatedProjects = await Promise.all(
        mergedProjects.map(async (project) => {
          // 同时加载项目详细信息和验证有效性
          const detailedProject = await loadProjectDetails(project)
          const validityCheck = await checkProjectValidity(detailedProject)
          return {
            ...detailedProject,
            isValid: validityCheck.isValid
          }
        })
      )
      
      // 5. 更新状态
      setHistoryProjects(validatedProjects)
      
      // 6. 更新localStorage（仅保存有效项目的数据，确保保留sourceFile信息）
      const validProjects = validatedProjects.filter(p => p.isValid)
      localStorage.setItem('historyProjects', JSON.stringify(validProjects))
      
      const validCount = validatedProjects.filter(p => p.isValid).length
      const invalidCount = validatedProjects.length - validCount
      const newProjectsCount = fsProjects.length - localProjects.filter(p => 
        fsProjects.some(fp => fp.outputDir === p.outputDir)
      ).length
      
      console.log('刷新结果:', {
        总项目: validatedProjects.length,
        有效项目: validCount,
        无效项目: invalidCount,
        新发现项目: Math.max(0, newProjectsCount)
      })
      
      let message = `${t('refresh_projects_status_complete')}\n\n`
      message += `${t('total_projects')}${validatedProjects.length}\n`
      message += `${t('valid_projects')}${validCount}\n`
      message += `${t('invalid_projects')}${invalidCount}`
      
      if (newProjectsCount > 0) {
        message += `\n${t('new_projects_found')}: ${newProjectsCount}`
      }
      
      alert(message)
      
    } catch (error) {
      console.error('刷新项目状态失败:', error)
      alert(t('refresh_projects_failed'))
    } finally {
      setLoadingHistory(false)
    }
  }

  // 批量删除项目状态
  const [selectedProjects, setSelectedProjects] = useState<Set<string>>(new Set())
  const [isBatchMode, setIsBatchMode] = useState<boolean>(false)

  // 批量删除功能
  const handleBatchDelete = async () => {
    if (selectedProjects.size === 0) {
      alert(t('no_projects_selected'))
      return
    }
    
    const selectedProjectList = historyProjects.filter(p => selectedProjects.has(p.id))
    const validProjects = selectedProjectList.filter(p => p.isValid)
    const invalidProjects = selectedProjectList.filter(p => !p.isValid)
    
    let confirmMessage = `${t('confirm_delete_projects', { count: selectedProjects.size })}\n\n`
    
    if (validProjects.length > 0) {
      confirmMessage += `${t('will_permanently_delete_valid_projects', { count: validProjects.length })}\n`
    }
    
    if (invalidProjects.length > 0) {
      confirmMessage += `${t('will_remove_invalid_projects', { count: invalidProjects.length })}\n`
    }
    
    confirmMessage += `\n${t('operation_cannot_be_undone')}`
    
    if (!confirm(confirmMessage)) return
    
    setLoadingHistory(true)
    
    try {
      const deleteResults = []
      
      // 删除有效项目的文件
      for (const project of validProjects) {
        try {
          const response = await fetch('/api/delete-project', {
            method: 'DELETE',
            headers: {
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              path: project.outputDir
            })
          })
          
          if (response.ok) {
            const result = await response.json()
            deleteResults.push({
              project: project.name,
              success: true,
              filesDeleted: result.deleted_files
            })
          } else {
            deleteResults.push({
              project: project.name,
              success: false,
              error: `HTTP ${response.status}`
            })
          }
        } catch (error) {
          deleteResults.push({
            project: project.name,
            success: false,
            error: error instanceof Error ? error.message : '未知错误'
          })
        }
      }
      
      // 从历史记录中移除所有选中的项目
      setHistoryProjects(prev => {
        const updated = prev.filter(p => !selectedProjects.has(p.id))
        localStorage.setItem('historyProjects', JSON.stringify(updated.filter(p => p.isValid)))
        return updated
      })
      
      // 清空选中状态
      setSelectedProjects(new Set())
      setIsBatchMode(false)
      
      // 如果当前项目被删除，清空状态
      if (currentProject && selectedProjects.has(currentProject.id)) {
        setCurrentProject(null)
        setCurrentChunkDir(null)
        setResult(null)
        setChunkSRTData({})
        setSrtAnalytics({})
      }
      
      // 显示结果
      const successCount = deleteResults.filter(r => r.success).length
      const failCount = deleteResults.filter(r => !r.success).length
      const totalFilesDeleted = deleteResults
        .filter(r => r.success)
        .reduce((sum, r) => sum + (r.filesDeleted || 0), 0)
      
      let resultMessage = `批量删除完成！\n\n`
      resultMessage += `成功: ${successCount + invalidProjects.length} 个项目\n`
      
      if (failCount > 0) {
        resultMessage += `失败: ${failCount} 个项目\n`
      }
      
      if (totalFilesDeleted > 0) {
        resultMessage += `删除文件: ${totalFilesDeleted} 个`
      }
      
      alert(resultMessage)
      
    } catch (error) {
      console.error('批量删除失败:', error)
      alert(`${t('batch_delete_failed')}${error instanceof Error ? error.message : t('unknown_error')}`)
    } finally {
      setLoadingHistory(false)
    }
  }

  // 切换选中状态
  const toggleProjectSelection = (projectId: string) => {
    setSelectedProjects(prev => {
      const newSet = new Set(prev)
      if (newSet.has(projectId)) {
        newSet.delete(projectId)
      } else {
        newSet.add(projectId)
      }
      return newSet
    })
  }

  // 全选/反选
  const toggleSelectAll = () => {
    if (selectedProjects.size === historyProjects.length) {
      setSelectedProjects(new Set())
    } else {
      setSelectedProjects(new Set(historyProjects.map(p => p.id)))
    }
  }
  const deleteHistoryProject = async (projectId: string) => {
    const project = historyProjects.find(p => p.id === projectId)
    if (!project) return
    
    const isValidProject = project.isValid
    const confirmMessage = isValidProject 
      ? `确定要删除项目"${project.name}"吗？\n\n⚠️ 这将永久删除以下内容：\n• 项目文件夹及所有音频块\n• 所有SRT字幕文件\n• 处理结果和配置文件\n\n此操作无法撤销！`
      : `确定要从历史记录中移除项目"${project.name}"吗？\n\n此项目的文件已不存在，仅会从历史记录中移除。`
    
    if (!confirm(confirmMessage)) return
    
    // 如果项目文件存在，则实际删除文件
    if (isValidProject) {
      try {
        setLoadingHistory(true)
        
        const response = await fetch('/api/delete-project', {
          method: 'DELETE',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            path: project.outputDir
          })
        })
        
        if (!response.ok) {
          const errorData = await response.json().catch(() => ({}))
          throw new Error(errorData.error || `删除失败: HTTP ${response.status}`)
        }
        
        const result = await response.json()
        
        if (result.success) {
          console.log(`项目删除成功:`, {
            项目名称: project.name,
            删除路径: result.deleted_path,
            删除文件数: result.deleted_files
          })
          
          alert(t('project_deleted_success', { name: project.name, count: result.deleted_files }))
        } else {
          throw new Error(result.message || '删除失败')
        }
        
      } catch (error) {
        console.error('删除项目文件失败:', error)
        alert(t('delete_project_files_failed', { error: error instanceof Error ? error.message : t('unknown_error') }))
      } finally {
        setLoadingHistory(false)
      }
    }
    
    // 从历史记录中移除项目
    setHistoryProjects(prev => {
      const updated = prev.filter(p => p.id !== projectId)
      localStorage.setItem('historyProjects', JSON.stringify(updated.filter(p => p.isValid)))
      return updated
    })
    
    // 如果删除的是当前项目，清空当前状态
    if (currentProject?.id === projectId) {
      setCurrentProject(null)
      setCurrentChunkDir(null)
      setResult(null)
      setChunkSRTData({})
      setSrtAnalytics({})
    }
    
    if (!isValidProject) {
      alert(t('project_removed_from_history', { name: project.name }))
    }
  }

  // 从文件系统扫描项目
  const scanProjectsFromFilesystem = async (): Promise<HistoryProject[]> => {
    try {
      const response = await fetch('/api/list-chunks')
      if (!response.ok) {
        throw new Error(`API错误: ${response.status}`)
      }
      
      const data = await response.json()
      const chunkDirs = data.chunks_dirs || []
      
      // 转换为HistoryProject格式
      const projects: HistoryProject[] = chunkDirs.map((dir: any) => {
        const timestamp = dir.created || Date.now()
        
        console.log(`扫描到项目:`, {
          name: dir.name,
          source_file: dir.source_file,
          project_name: dir.project_name,
          metadata_source: dir.metadata_source,
          path: dir.path
        })
        
        // 优先使用project_name，如果没有则使用source_file去扩展名
        const sourceFile = dir.source_file || '未知文件'
        const projectName = dir.project_name || sourceFile.replace(/\.[^/.]+$/, "") || '未知项目'
        
        return {
          id: dir.name, // 使用目录名作为ID
          name: projectName,
          sourceFile: sourceFile,
          outputDir: dir.path,
          createdAt: typeof timestamp === 'string' ? parseInt(timestamp) * 1000 : timestamp,
          totalChunks: dir.total_chunks || 0,
          processedChunks: 0, // 将在后续扫描中计算
          coveragePercent: 0, // 将在后续扫描中计算
          chunks: undefined, // 延迟加载
          srtData: {}, // 延迟加载
          isValid: true // 从API返回的都是有效的
        }
      })
      
      return projects
    } catch (error) {
      console.error('扫描文件系统项目失败:', error)
      return []
    }
  }

  // 加载项目的详细信息（chunks和SRT数据）
  const loadProjectDetails = async (project: HistoryProject): Promise<HistoryProject> => {
    try {
      // 检查并读取manifest.json获取chunks信息
      const response = await fetch(`/api/check-directory?path=${encodeURIComponent(project.outputDir)}`)
      if (!response.ok) {
        return { ...project, isValid: false }
      }
      
      const dirData = await response.json()
      if (!dirData.exists || !dirData.valid) {
        return { ...project, isValid: false }
      }
      
      // 读取manifest文件获取完整的chunks信息
      try {
        const manifestResponse = await fetch(`/api/get-manifest?path=${encodeURIComponent(project.outputDir)}`)
        if (manifestResponse.ok) {
          const manifestData = await manifestResponse.json()
          if (manifestData.success && manifestData.manifest) {
            const manifest = manifestData.manifest
            const chunks = manifest.chunks || []
            
            console.log(`读取项目元数据 ${project.id}:`, {
              'API来源': manifestData.source,
              '项目元数据': manifest.project_metadata,
              'manifest中的source_file': manifest.source_file,
              'manifest中的project_name': manifest.project_name
            })
            
            // 优先使用项目元数据中的信息
            let sourceFile = '未知文件'
            let projectName = '未知项目'
            
            if (manifest.project_metadata) {
              // 使用project_metadata.json中的信息
              sourceFile = manifest.project_metadata.source_file || manifest.source_file || project.sourceFile || '未知文件'
              projectName = manifest.project_metadata.project_name || sourceFile.replace(/\.[^/.]+$/, "")
            } else {
              // 回退到manifest.json中的信息
              sourceFile = manifest.source_file || project.sourceFile || '未知文件'
              projectName = manifest.project_name || sourceFile.replace(/\.[^/.]+$/, "")
            }
            
            console.log(`项目 ${project.id} 最终信息:`, {
              'sourceFile': sourceFile,
              'projectName': projectName
            })
            
            return {
              ...project,
              sourceFile: sourceFile,
              name: projectName,
              chunks: chunks,
              totalChunks: chunks.length,
              isValid: true
            }
          }
        }
      } catch (manifestError) {
        console.warn(`无法读取项目 ${project.id} 的manifest文件:`, manifestError)
      }
      
      // 如果无法读取manifest，保持基本信息
      return {
        ...project,
        isValid: true
      }
    } catch (error) {
      console.error(`加载项目详情失败 ${project.id}:`, error)
      return { ...project, isValid: false }
    }
  }

  // 合并localStorage和文件系统的项目
  const mergeProjects = (localProjects: HistoryProject[], fsProjects: HistoryProject[]): HistoryProject[] => {
    const merged = new Map<string, HistoryProject>()
    
    // 首先添加文件系统中的项目（真实存在的）
    fsProjects.forEach(project => {
      console.log(`添加文件系统项目: ${project.name} (sourceFile: ${project.sourceFile})`)
      merged.set(project.outputDir, project)
    })
    
    // 然后合并localStorage中的数据（包含SRT数据和进度信息）
    localProjects.forEach(localProject => {
      const existing = merged.get(localProject.outputDir)
      if (existing) {
        // 合并数据：保留localStorage中的SRT数据和进度，但优先使用文件系统中的sourceFile
        const finalSourceFile = existing.sourceFile || localProject.sourceFile
        const finalName = existing.name || localProject.name
        
        console.log(`合并项目: ${localProject.outputDir}`, {
          '文件系统 sourceFile': existing.sourceFile,
          'localStorage sourceFile': localProject.sourceFile,
          '最终 sourceFile': finalSourceFile,
          '最终 name': finalName
        })
        
        merged.set(localProject.outputDir, {
          ...existing,
          // 优先使用文件系统中的sourceFile信息，如果不存在才使用localStorage中的
          sourceFile: finalSourceFile,
          name: finalName,
          srtData: localProject.srtData || {},
          processedChunks: localProject.processedChunks || 0,
          coveragePercent: localProject.coveragePercent || 0,
          chunks: localProject.chunks // 如果localStorage有chunks数据就使用
        })
      } else {
        // localStorage中的项目在文件系统中不存在，标记为无效
        merged.set(localProject.outputDir, {
          ...localProject,
          isValid: false
        })
      }
    })
    
    // 转换为数组并按创建时间排序
    return Array.from(merged.values()).sort((a, b) => b.createdAt - a.createdAt)
  }

  // 初始化时加载历史记录 - 改为扫描文件系统
  useEffect(() => {
    const initializeProjects = async () => {
      setLoadingHistory(true)
      
      try {
        // 1. 从 localStorage 加载保存的数据
        let localProjects: HistoryProject[] = []
        const savedHistory = localStorage.getItem('historyProjects')
        if (savedHistory) {
          try {
            localProjects = JSON.parse(savedHistory)
          } catch (error) {
            console.error('解析localStorage数据失败:', error)
          }
        }
        
        // 2. 从文件系统扫描项目
        const fsProjects = await scanProjectsFromFilesystem()
        
        // 3. 合并两者数据
        const mergedProjects = mergeProjects(localProjects, fsProjects)
        
        // 4. 设置初始状态
        setHistoryProjects(mergedProjects)
        
        console.log(`历史项目加载完成: 共${mergedProjects.length}个项目`)
        console.log(`- 文件系统: ${fsProjects.length}个项目`)
        console.log(`- localStorage: ${localProjects.length}个项目`)
        
        // 5. 异步验证项目有效性（可选）
        if (mergedProjects.length > 0) {
          // 延迟执行验证，避免阻塞初始化
          setTimeout(async () => {
            try {
              const validatedProjects = await Promise.all(
                mergedProjects.map(async (project) => {
                  // 同时加载项目详细信息和验证有效性
                  const detailedProject = await loadProjectDetails(project)
                  const validityCheck = await checkProjectValidity(detailedProject)
                  return {
                    ...detailedProject,
                    isValid: validityCheck.isValid
                  }
                })
              )
              
              // 检查是否有变化
              const hasChanges = validatedProjects.some((validated, index) => 
                validated.isValid !== mergedProjects[index].isValid
              )
              
              if (hasChanges) {
                setHistoryProjects(validatedProjects)
                // 更新localStorage（仅保存有效项目的SRT数据）
                const validProjects = validatedProjects.filter(p => p.isValid)
                localStorage.setItem('historyProjects', JSON.stringify(validProjects))
                console.log('项目有效性验证完成')
              }
            } catch (error) {
              console.error('验证项目有效性失败:', error)
            }
          }, 2000)
        }
        
      } catch (error) {
        console.error('初始化历史项目失败:', error)
        // 回退到仅从lstorage模式
        const savedHistory = localStorage.getItem('historyProjects')
        if (savedHistory) {
          try {
            const projects: HistoryProject[] = JSON.parse(savedHistory)
            setHistoryProjects(projects)
          } catch (e) {
            console.error('回退加载失败:', e)
          }
        }
      } finally {
        setLoadingHistory(false)
      }
    }
    
    initializeProjects()
  }, [])

  // 时间格式化函数
  const formatTime = (ms: number): string => {
    const seconds = Math.floor(ms / 1000)
    const minutes = Math.floor(seconds / 60)
    const hours = Math.floor(minutes / 60)
    
    if (hours > 0) {
      return `${hours}:${(minutes % 60).toString().padStart(2, '0')}:${(seconds % 60).toString().padStart(2, '0')}`
    } else {
      return `${minutes}:${(seconds % 60).toString().padStart(2, '0')}`
    }
  }

  // 交互式时间轴播放器组件
  const TimelineVisualization = ({ analysis, chunkId }: { analysis: SRTAnalysis, chunkId: string }) => {
    const [currentTime, setCurrentTime] = useState<number>(0) // 当前播放时间（毫秒）
    const [isPlaying, setIsPlaying] = useState<boolean>(false)
    const [playbackRate, setPlaybackRate] = useState<number>(1.0)
    const [volumePercent, setVolumePercent] = useState<number>(100) // 0 - 300 音量百分比
    const [currentSegment, setCurrentSegment] = useState<SRTSegment | null>(null)
    const [audioLoaded, setAudioLoaded] = useState<boolean>(false)
    const [audioError, setAudioError] = useState<string | null>(null)
    const timelineRef = useRef<HTMLDivElement>(null)
    const audioRef = useRef<HTMLAudioElement>(null)
    const intervalRef = useRef<NodeJS.Timeout | null>(null)
    // WebAudio 引用，用于实现 >100% 放大
    const audioContextRef = useRef<AudioContext | null>(null)
    const gainNodeRef = useRef<GainNode | null>(null)
    const sourceNodeRef = useRef<MediaElementAudioSourceNode | null>(null)
    const sourceNodeElRef = useRef<HTMLAudioElement | null>(null) // 记录当前绑定的 <audio>
    const audioGraphConnectedRef = useRef<boolean>(false)

    const totalDuration = analysis.totalDuration
    const timelineHeight = 48 // 增大时间轴高度
    
    // 确保音频图已建立（AudioContext + MediaElementSource + Gain）
    const ensureAudioGraph = async () => {
      // 仅在需要>100%放大时建立音频图
      if (volumePercent <= 100) {
        return
      }
      const el = audioRef.current
      if (!el) return
      // 创建/恢复 AudioContext
      if (!audioContextRef.current) {
        const Ctx = (window as any).AudioContext || (window as any).webkitAudioContext
        if (!Ctx) return
        audioContextRef.current = new Ctx()
      }
      const ctx = audioContextRef.current
      if (ctx && ctx.state === 'suspended') {
        try { await ctx.resume() } catch {}
      }
      // 若已存在 sourceNode 但绑定的是旧的 <audio> 实例，则断开并重建
      if (sourceNodeRef.current && sourceNodeElRef.current && sourceNodeElRef.current !== el) {
        try { sourceNodeRef.current.disconnect() } catch {}
        sourceNodeRef.current = null
        audioGraphConnectedRef.current = false
      }
      // 仅创建一次 MediaElementSource（同一 <audio> 只能创建一次）
      if (!sourceNodeRef.current) {
        try {
          sourceNodeRef.current = audioContextRef.current!.createMediaElementSource(el)
          // 记录当前绑定的 element
          sourceNodeElRef.current = el
        } catch (e: any) {
          console.warn('创建 MediaElementSource 失败，回退到原生音量:', e?.name || e)
          // 若已被其他地方创建，将无法获取引用，只能回退
          audioGraphConnectedRef.current = false
          sourceNodeRef.current = null
          sourceNodeElRef.current = null
          return
        }
      }
      // 创建增益节点
      if (!gainNodeRef.current && ctx) {
        gainNodeRef.current = ctx.createGain()
      }
      // 连接音频图（仅一次）
      if (!audioGraphConnectedRef.current && sourceNodeRef.current && gainNodeRef.current) {
        try {
          sourceNodeRef.current.connect(gainNodeRef.current)
          gainNodeRef.current.connect(ctx!.destination)
          audioGraphConnectedRef.current = true
        } catch (e) {
          console.warn('连接音频图失败，回退到原生音量:', e)
          try { sourceNodeRef.current?.disconnect() } catch {}
          audioGraphConnectedRef.current = false
        }
      }
    }

    // 应用音量：0-300%（>100% 通过 GainNode 放大）
    const applyVolume = async (percent: number) => {
      const clamped = Math.max(0, Math.min(300, Math.round(percent)))
      const el = audioRef.current
      // 尝试走 WebAudio 放大链路（仅当>100%）
      try { await ensureAudioGraph() } catch (e) { console.warn('ensureAudioGraph 异常:', e) }
      if (gainNodeRef.current && audioGraphConnectedRef.current) {
        try {
          if (el) {
            el.muted = false
            el.volume = 1 // 由 Gain 控制音量
          }
          gainNodeRef.current.gain.value = clamped / 100
          return
        } catch (e) {
          console.warn('应用 Gain 失败，回退到原生音量:', e)
        }
      }
      // 回退：使用原生音量（上限 1.0，无法>100%）
      if (el) {
        el.muted = false
        el.volume = Math.max(0, Math.min(1, clamped / 100))
      }
    }
    
    // 获取音频文件URL（memoize，避免每次渲染重建 <audio>）
    const audioUrl = useMemo(() => {
      if (!result?.chunks) return null
      const chunk = result.chunks.find(c => c.idx.toString() === chunkId)
      if (!chunk?.file) return null
      const normalizedPath = chunk.file.replace(/\\/g, '/')
      const url = `/api/download?file=${encodeURIComponent(normalizedPath)}`
      console.log(`音频块 ${chunkId} URL:`, url)
      return url
    }, [result?.chunks, chunkId])
    
    if (totalDuration === 0) {
      return (
        <div className="p-6 bg-gray-50 rounded-xl border">
          <div className="text-base text-gray-500">无效的音频时长数据</div>
        </div>
      )
    }
    
    // 音频事件处理
    const handleAudioLoadedData = () => {
      console.log(`音频块 ${chunkId} 加载成功`)
      setAudioLoaded(true)
      setAudioError(null)
      if (audioRef.current) {
        // 同步音频时长
        const audioDurationMs = audioRef.current.duration * 1000
        console.log(`音频块 ${chunkId} 时长信息:`, {
          实际时长: audioDurationMs,
          SRT分析时长: totalDuration,
          音频URL: audioUrl,
          音频状态: {
            可播放: audioRef.current.duration > 0,
            网络状态: audioRef.current.networkState,
            就绪状态: audioRef.current.readyState
          }
        })
        // 应用当前音量（原生音量）
        applyVolume(volumePercent)
      }
    }
    
    const handleAudioError = (event: any) => {
      console.error(`音频块 ${chunkId} 加载错误:`, {
        event: event?.type || 'unknown event',
        target: event?.target?.src || 'unknown source',
        audioUrl: audioUrl,
        chunkId: chunkId
      })
      
      let errorMessage = '音频加载失败'
      
      if (audioRef.current) {
        const audio = audioRef.current
        const error = audio.error
        
        if (error) {
          switch (error.code) {
            case MediaError.MEDIA_ERR_ABORTED:
              errorMessage = '音频加载被中止'
              break
            case MediaError.MEDIA_ERR_NETWORK:
              errorMessage = '网络错误'
              break
            case MediaError.MEDIA_ERR_DECODE:
              errorMessage = '音频解码错误'
              break
            case MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED:
              errorMessage = '音频格式不支持'
              break
            default:
              errorMessage = `未知错误 (${error.code})`
          }
          console.error(`音频错误详情:`, {
            errorCode: error.code,
            errorMessage: error.message,
            audioUrl: audioUrl,
            chunkId: chunkId,
            networkState: audio.networkState,
            readyState: audio.readyState
          })
        } else {
          console.error(`音频错误但无error对象:`, {
            audioUrl: audioUrl,
            chunkId: chunkId,
            networkState: audio.networkState,
            readyState: audio.readyState
          })
        }
      }
      
      setAudioError(errorMessage)
      setAudioLoaded(false)
      setIsPlaying(false)
    }
    
    const handleAudioTimeUpdate = () => {
      if (audioRef.current) {
        const currentTimeMs = audioRef.current.currentTime * 1000
        setCurrentTime(currentTimeMs)
      }
    }
    
    const handleAudioEnded = () => {
      setIsPlaying(false)
      setCurrentTime(totalDuration)
    }
    
    // 播放控制
    const togglePlay = async () => {
      if (!audioRef.current || !audioLoaded) {
        console.warn('音频未加载完成')
        return
      }
      
      try {
        if (isPlaying) {
          audioRef.current.pause()
          setIsPlaying(false)
        } else {
          // 根据当前音量决定是否建立音频图
          if (volumePercent > 100) {
            await ensureAudioGraph()
          }
          await applyVolume(volumePercent)
          // 同步播放速率
          if (audioRef.current) {
            audioRef.current.playbackRate = playbackRate
          }
          if (audioRef.current) audioRef.current.muted = false
          try {
            await audioRef.current!.play()
          } catch (e: any) {
            console.error('audio.play() 失败:', e?.name || e, e)
            throw e
          }
          setIsPlaying(true)
        }
      } catch (error) {
        console.error('音频播放错误:', error)
        setAudioError('音频播放失败')
        setIsPlaying(false)
      }
    }
    
    // 停止播放
    const stopPlay = () => {
      if (audioRef.current) {
        audioRef.current.pause()
        audioRef.current.currentTime = 0
        setIsPlaying(false)
        setCurrentTime(0)
      }
    }
    
    // 跳转到指定时间
    const seekTo = (time: number) => {
      const targetTime = Math.max(0, Math.min(time, totalDuration))
      const targetTimeSeconds = targetTime / 1000
      
      if (audioRef.current) {
        audioRef.current.currentTime = targetTimeSeconds
      }
      setCurrentTime(targetTime)
    }
    
    // 设置播放速度
    const handlePlaybackRateChange = (rate: number) => {
      setPlaybackRate(rate)
      if (audioRef.current) {
        audioRef.current.playbackRate = rate
      }
    }

    // 设置音量（0-300%）并持久化
    const handleVolumeChange = async (percent: number) => {
      const clamped = Math.max(0, Math.min(300, Math.round(percent)))
      setVolumePercent(clamped)
      try {
        localStorage.setItem('timeline_volume_percent', String(clamped))
      } catch {}
      await applyVolume(clamped)
    }
    
    // 点击时间轴跳转
    const handleTimelineClick = (event: React.MouseEvent<HTMLDivElement>) => {
      if (timelineRef.current) {
        const rect = timelineRef.current.getBoundingClientRect()
        const clickX = event.clientX - rect.left
        const clickPercent = clickX / rect.width
        const targetTime = clickPercent * totalDuration
        seekTo(targetTime)
      }
    }
    
    // 根据当前时间查找对应的字幕段
    useEffect(() => {
      const segment = analysis.segments.find(seg => 
        currentTime >= seg.start && currentTime <= seg.end
      )
      setCurrentSegment(segment || null)
    }, [currentTime, analysis.segments])
    
    // 清理定时器
    useEffect(() => {
      return () => {
        if (intervalRef.current) {
          clearInterval(intervalRef.current)
        }
      }
    }, [])
    
    // 键盘事件处理 - 空格键播放/暂停
    useEffect(() => {
      const handleKeyPress = (event: KeyboardEvent) => {
        // 只在不是输入框等编辑元素时响应空格键
        const target = event.target as HTMLElement
        const isInputElement = target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.contentEditable === 'true'
        
        if (event.code === 'Space' && !isInputElement) {
          event.preventDefault() // 阻止页面滚动
          togglePlay()
        }
      }
      
      // 添加全局键盘事件监听
      document.addEventListener('keydown', handleKeyPress)
      
      // 清理事件监听器
      return () => {
        document.removeEventListener('keydown', handleKeyPress)
      }
    }, [isPlaying, totalDuration, playbackRate]) // 依赖数组包含togglePlay所需的状态

    // 首次从 localStorage 读取音量并应用
    useEffect(() => {
      try {
        const saved = localStorage.getItem('timeline_volume_percent')
        if (saved != null) {
          const parsed = parseInt(saved, 10)
          const clamped = isNaN(parsed) ? 100 : Math.max(0, Math.min(300, parsed))
          setVolumePercent(clamped)
          applyVolume(clamped)
        } else {
          applyVolume(100)
        }
      } catch {
        applyVolume(100)
      }
      return () => {
        // 断开并关闭 WebAudio 资源
        try { sourceNodeRef.current?.disconnect() } catch {}
        try { gainNodeRef.current?.disconnect() } catch {}
        try { audioContextRef.current?.close() } catch {}
        audioGraphConnectedRef.current = false
        sourceNodeRef.current = null
        sourceNodeElRef.current = null
        gainNodeRef.current = null
        audioContextRef.current = null
      }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])
    
    // 音量变化时应用
    useEffect(() => {
      applyVolume(volumePercent)
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [volumePercent])
    
    const currentTimePercent = totalDuration > 0 ? (currentTime / totalDuration) * 100 : 0
    
    return (
      <div className="w-full bg-gradient-to-br from-slate-50 to-slate-100 rounded-xl border p-6 shadow-lg">
        {/* 隐藏的音频元素 */}
        {audioUrl && (
          <audio
            ref={audioRef}
            src={audioUrl}
            crossOrigin="anonymous"
            onLoadedData={handleAudioLoadedData}
            onError={handleAudioError}
            onTimeUpdate={handleAudioTimeUpdate}
            onEnded={handleAudioEnded}
            preload="auto"
            className="hidden"
          />
        )}
        
        {/* 播放器头部 */}
        <div className="flex justify-between items-center mb-6">
          <div className="flex items-center gap-6">
            <span className="text-xl font-bold text-gray-800">{t('interactive_transcription_timeline')}</span>
            <div className="flex items-center gap-4">
              <span className="text-lg text-gray-600">
                {t('coverage')}: <span className="font-bold text-3xl text-blue-600">{analysis.coveragePercent.toFixed(1)}%</span>
              </span>
              <span className="text-base text-gray-500">
                {analysis.segments.length} {t('subtitle_segments')}
              </span>
              
              {/* 音频状态显示 */}
              {audioUrl && (
                <div className="flex items-center gap-2">
                  {audioLoaded ? (
                    <span className="text-sm text-green-600 bg-green-100 px-2 py-1 rounded-full">
                      🔊 {t('audio_loaded')}
                    </span>
                  ) : audioError ? (
                    <div className="flex items-center gap-2">
                      <span className="text-sm text-red-600 bg-red-100 px-2 py-1 rounded-full">
                        ⚠️ {audioError}
                      </span>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          console.log('音频诊断信息:', {
                            音频URL: audioUrl,
                            音频块ID: chunkId,
                            浏览器支持: {
                              MP3: document.createElement('audio').canPlayType('audio/mpeg'),
                              WAV: document.createElement('audio').canPlayType('audio/wav'),
                              OGG: document.createElement('audio').canPlayType('audio/ogg')
                            },
                            音频元素状态: audioRef.current ? {
                              src: audioRef.current.src,
                              networkState: audioRef.current.networkState,
                              readyState: audioRef.current.readyState,
                              error: audioRef.current.error
                            } : '无音频元素'
                          })
                          alert(t('diagnose_hint'))
                        }}
                        className="text-xs px-2 py-1"
                      >
                        {t('diagnose')}
                      </Button>
                    </div>
                  ) : (
                    <span className="text-sm text-yellow-600 bg-yellow-100 px-2 py-1 rounded-full">
                      🔄 {t('loading')}
                    </span>
                  )}
                </div>
              )}
              
              {!audioUrl && (
                <span className="text-sm text-gray-500 bg-gray-100 px-2 py-1 rounded-full">
                  🔇 无音频文件
                </span>
              )}
            </div>
          </div>
          
          {/* 播放控制按钮 */
          }
          <div className="flex items-center gap-4">
            {/* 音量控制（0-300%） */}
            <div className="flex items-center gap-2">
              <span className="text-sm text-gray-600">音量</span>
              <input
                type="range"
                min={0}
                max={300}
                step={1}
                value={volumePercent}
                onChange={(e) => handleVolumeChange(Number(e.target.value))}
                className="w-28"
                disabled={!audioLoaded}
                aria-label="音量"
              />
              <span className="text-xs text-gray-500 w-12 text-right">{volumePercent}%</span>
            </div>

            <select 
              value={playbackRate} 
              onChange={(e) => handlePlaybackRateChange(Number(e.target.value))}
              className="px-3 py-1 border rounded-md text-sm bg-white"
              disabled={!audioLoaded}
            >
              <option value={0.5}>0.5x</option>
              <option value={1.0}>1.0x</option>
              <option value={1.5}>1.5x</option>
              <option value={2.0}>2.0x</option>
            </select>
            
            <Button
              size="sm"
              variant="outline"
              onClick={togglePlay}
              disabled={!audioLoaded}
              className="flex items-center gap-2 px-4 py-2"
            >
              {isPlaying ? t('pause') : t('play')}
            </Button>
            
            <Button
              size="sm"
              variant="outline"
              onClick={stopPlay}
              disabled={!audioLoaded}
              className="flex items-center gap-2 px-4 py-2"
            >
              {t('stop')}
            </Button>
          </div>
        </div>
        
        {/* 时间显示和缩放控制 */}
        <div className="flex justify-between items-center mb-4">
          <div className="flex items-center gap-4">
            <span className="text-lg font-mono text-gray-700">
              {formatTime(currentTime)} / {formatTime(totalDuration)}
            </span>
            <span className="text-base text-gray-600">
              进度: {currentTimePercent.toFixed(1)}%
            </span>
          </div>
          
          <div className="flex items-center gap-3">
            <span className="text-sm text-gray-600">时间轴显示模式:</span>
            <select 
              className="px-3 py-1 border rounded-md text-sm bg-white"
              title="选择时间轴显示模式，优化短字幕段的可见性"
            >
              <option value="adaptive">智能适应 (推荐)</option>
              <option value="proportional">按比例显示</option>
            </select>
            
            <div className="flex items-center gap-2 ml-2">
              <span className="text-sm text-gray-600">最小段宽:</span>
              <span className="text-xs bg-blue-100 text-blue-800 px-2 py-1 rounded">
                0.8%
              </span>
            </div>
          </div>
        </div>
        
        {/* 主时间轴 - 占满整行 */}
        <div className="w-full mb-6">
          <div 
            ref={timelineRef}
            className="relative w-full bg-gray-400 rounded-xl shadow-inner cursor-pointer hover:bg-gray-300 transition-colors"
            style={{ height: `${timelineHeight}px` }}
            onClick={handleTimelineClick}
          >
            {/* 已转录的段落 */}
            {analysis.segments.map((segment, index) => {
              const leftPercent = (segment.start / totalDuration) * 100
              const widthPercent = ((segment.end - segment.start) / totalDuration) * 100
              const isCurrentSegment = currentSegment === segment
              
              // 智能调整字幕段显示宽度 - 确保短字幕段也能清晰可见
              const minWidthPercent = 0.8 // 最小宽度0.8%
              const adaptiveWidthPercent = Math.max(widthPercent, minWidthPercent)
              
              // 如果字幕段很短但时长不短，增加透明度提示
              const isVeryShort = widthPercent < 1.5 && (segment.end - segment.start) > 5000 // 5秒以上但显示很短
              const opacity = isVeryShort ? 'opacity-90' : ''
              
              return (
                <div
                  key={`segment-${index}`}
                  className={`absolute rounded-lg shadow-md transition-all cursor-pointer ${opacity} ${
                    isCurrentSegment 
                      ? 'bg-gradient-to-r from-blue-400 via-blue-500 to-blue-600 transform scale-y-110 z-10 border-2 border-blue-300' 
                      : 'bg-gradient-to-r from-green-400 via-green-500 to-green-600 hover:from-green-500 hover:via-green-600 hover:to-green-700 hover:scale-y-105 hover:z-10'
                  }`}
                  style={{
                    left: `${leftPercent}%`,
                    width: `${adaptiveWidthPercent}%`,
                    height: `${timelineHeight - 4}px`,
                    top: '2px',
                    // 为短字幕段添加脉冲动画提醒
                    animation: isVeryShort ? 'pulse 2s infinite' : 'none'
                  }}
                  onClick={(e) => {
                    e.stopPropagation()
                    seekTo(segment.start)
                  }}
                  title={`${formatTime(segment.start)} - ${formatTime(segment.end)}\n时长: ${formatTime(segment.end - segment.start)}\n${segment.text.substring(0, 200)}${segment.text.length > 200 ? '...' : ''}${isVeryShort ? '\n⚠️ 此段落在时间轴上显示较小，但实际时长较长' : ''}`}
                >
                  {/* 为短字幕段添加标记 */}
                  {isVeryShort && (
                    <div className="absolute -top-1 -right-1 w-3 h-3 bg-yellow-400 rounded-full border border-white text-xs flex items-center justify-center">
                      !
                    </div>
                  )}
                </div>
              )
            })}
            
            {/* 大间隙标记 */}
            {analysis.largeGaps.map((gap, index) => {
              const leftPercent = (gap.start / totalDuration) * 100
              const widthPercent = ((gap.end - gap.start) / totalDuration) * 100
              
              // 确保大间隙也有最小宽度
              const minWidthPercent = 1.0 // 大间隙最小宽度1%
              const adaptiveWidthPercent = Math.max(widthPercent, minWidthPercent)
              
              return (
                <div
                  key={`gap-${index}`}
                  className="absolute bg-gradient-to-r from-red-400 via-red-500 to-red-600 rounded-lg shadow-md opacity-80 hover:opacity-100 transition-all cursor-pointer hover:scale-y-105 hover:z-10"
                  style={{
                    left: `${leftPercent}%`,
                    width: `${adaptiveWidthPercent}%`,
                    height: `${timelineHeight - 8}px`,
                    top: '4px'
                  }}
                  onClick={(e) => {
                    e.stopPropagation()
                    seekTo(gap.start)
                  }}
                  title={`⚠️ 未转录区间: ${formatTime(gap.start)} - ${formatTime(gap.end)}\n时长: ${formatTime(gap.duration)}\n点击跳转到此位置`}
                >
                  {/* 为大间隙添加警告标记 */}
                  <div className="absolute top-0 left-1/2 transform -translate-x-1/2 -translate-y-1 text-white text-xs font-bold">
                    ⚠️
                  </div>
                </div>
              )
            })}
            
            {/* 播放进度指示器 */}
            <div
              className="absolute w-1 bg-red-600 shadow-lg z-20 transition-all duration-100"
              style={{
                left: `${currentTimePercent}%`,
                height: `${timelineHeight}px`,
                top: 0
              }}
            >
              {/* 播放头 */}
              <div className="absolute w-4 h-4 bg-red-600 rounded-full shadow-lg -translate-x-1.5 -translate-y-1 border-2 border-white" />
            </div>
            
            {/* 时间刻度线 */}
            {[10, 20, 30, 40, 50, 60, 70, 80, 90].map(percent => (
              <div
                key={percent}
                className="absolute w-px bg-gray-500 opacity-40"
                style={{ 
                  left: `${percent}%`, 
                  height: `${timelineHeight * 0.6}px`,
                  top: `${timelineHeight * 0.2}px`
                }}
              />
            ))}
          </div>
          
          {/* 详细时间刻度 */}
          <div className="flex justify-between text-sm text-gray-500 mt-2 px-2">
            {[0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100].map(percent => (
              <span key={percent} className="text-center font-mono">
                {formatTime((totalDuration * percent) / 100)}
              </span>
            ))}
          </div>
        </div>
        
        {/* 当前字幕显示 - 始终保持固定高度避免布局闪烁 */}
        <div className="bg-blue-50 border border-blue-200 rounded-xl p-6 mb-6 min-h-[120px] transition-all duration-200">
          {currentSegment ? (
            <>
              <div className="flex items-start justify-between mb-3">
                <span className="text-base font-bold text-blue-800">
                  当前字幕段 ({formatTime(currentSegment.start)} - {formatTime(currentSegment.end)})
                </span>
                <span className="text-sm text-blue-600 bg-blue-100 px-3 py-1 rounded-full">
                  时长: {formatTime(currentSegment.end - currentSegment.start)}
                </span>
              </div>
              <div className="text-lg text-gray-800 leading-relaxed">
                {currentSegment.text}
              </div>
            </>
          ) : (
            <div className="flex items-center justify-center h-full">
              <div className="text-center">
                <div className="text-base font-medium text-blue-600 mb-2">
                  当前字幕段
                </div>
                <div className="text-sm text-gray-500">
                  {audioLoaded 
                    ? t('audio_playback_hint')
                    : t('load_audio_first')
                  }
                </div>
              </div>
            </div>
          )}
        </div>
        
        {/* 快捷跳转按钮 */}
        <div className="flex flex-wrap gap-3 mb-6">
          <Button size="sm" variant="outline" onClick={() => seekTo(0)}>
            ⏮️ {t('start')}
          </Button>
          <Button size="sm" variant="outline" onClick={() => seekTo(Math.max(0, currentTime - 10000))}>
            ⏪ -10s
          </Button>
          <Button size="sm" variant="outline" onClick={() => seekTo(Math.min(totalDuration, currentTime + 10000))}>
            ⏩ +10s
          </Button>
          <Button size="sm" variant="outline" onClick={() => seekTo(totalDuration)}>
            ⏭️ {t('end')}
          </Button>
          
          {/* 跳转到问题区域 */}
          {analysis.largeGaps.length > 0 && (
            <div className="flex gap-2 ml-4">
              <span className="text-sm text-gray-600 self-center">{t('jump_to_issue')}</span>
              {analysis.largeGaps.slice(0, 3).map((gap, index) => (
                <Button 
                  key={index}
                  size="sm" 
                  variant="destructive" 
                  onClick={() => seekTo(gap.start)}
                >
                  ⚠️ {t('gap_n', { n: index + 1 })}
                </Button>
              ))}
            </div>
          )}
        </div>
        
        {/* 操作说明已移动到页面顶部，仅显示一次 */}
        
        {/* 音频故障排除指南 */}
        {audioError && (
          <div className="bg-red-50 border border-red-200 rounded-lg p-4 mb-6">
            <div className="text-sm text-red-800">
              <span className="font-semibold">🔧 故障排除：</span>
              <div className="mt-2 space-y-2">
                <div>• <strong>网络错误</strong>：检查网络连接，确保后端服务正常运行</div>
                <div>• <strong>音频格式不支持</strong>：检查浏览器是否支持该音频格式（WAV/MP3/OGG）</div>
                <div>• <strong>文件不存在</strong>：音频文件可能已被删除或移动</div>
                <div>• <strong>路径错误</strong>：检查音频块的文件路径是否正确</div>
                <div>• 点击上方的 <strong>🔍 诊断</strong> 按钮查看详细错误信息</div>
              </div>
            </div>
          </div>
        )}
        
        {/* 图例 */}
        <div className="flex justify-between items-center text-base mb-6">
          <div className="flex items-center gap-8">
            <div className="flex items-center gap-3">
              <div className="w-6 h-4 bg-gradient-to-r from-green-400 to-green-600 rounded-lg shadow-sm"></div>
              <span className="text-gray-700 font-medium">{t('transcribed_region')}</span>
            </div>
            <div className="flex items-center gap-3">
              <div className="w-6 h-4 bg-gradient-to-r from-blue-400 to-blue-600 rounded-lg shadow-sm"></div>
              <span className="text-gray-700 font-medium">{t('current_playback_position')}</span>
            </div>
            <div className="flex items-center gap-3">
              <div className="w-6 h-4 bg-gradient-to-r from-red-400 to-red-600 rounded-lg shadow-sm"></div>
              <span className="text-gray-700 font-medium">{t('large_gap', { threshold: gapThreshold })}</span>
            </div>
            <div className="flex items-center gap-3">
              <div className="w-6 h-4 bg-gray-400 rounded-lg shadow-sm"></div>
              <span className="text-gray-700 font-medium">{t('untranscribed_region')}</span>
            </div>
          </div>
          <span className="text-gray-600 font-semibold text-lg">
            {analysis.largeGaps.length > 0 ? `⚠️ ${t('issue_areas', { count: analysis.largeGaps.length })}` : `✅ ${t('no_issue_areas')}`}
          </span>
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-8 mb-8">
          <div className="bg-white p-6 rounded-xl shadow-sm border">
            <div className="font-bold text-2xl text-green-600">{formatTime(analysis.coveredDuration)}</div>
            <div className="text-sm text-gray-500 mt-2">{t('total_segments', { count: analysis.segments.length })}</div>
          </div>
          <div className="bg-white p-6 rounded-xl shadow-sm border">
            <div className="text-gray-600 text-base mb-3">{t('total_duration')}</div>
            <div className="font-bold text-2xl text-blue-600">{formatTime(analysis.totalDuration)}</div>
            <div className="text-sm text-gray-500 mt-2">{t('complete_audio_block')}</div>
          </div>
          <div className="bg-white p-6 rounded-xl shadow-sm border">
            <div className="text-gray-600 text-base mb-3">{t('coverage')}</div>
            <div className="font-bold text-2xl text-purple-600">{analysis.segments.length}</div>
            <div className="text-sm text-gray-500 mt-2">{t('average_segment_duration', { duration: analysis.segments.length > 0 ? formatTime(analysis.coveredDuration / analysis.segments.length) : '0:00' })}</div>
          </div>
          <div className="bg-white p-6 rounded-xl shadow-sm border">
            <div className="text-gray-600 text-base mb-3">{t('gap_count')}</div>
            <div className="font-bold text-2xl text-orange-600">{analysis.gaps.length}</div>
            <div className="text-sm text-gray-500 mt-2">{t('large_gaps_count', { count: analysis.largeGaps.length })}</div>
          </div>
        </div>
        
        {/* 大间隙简要提示（可展开详情） */}
        {analysis.largeGaps.length > 0 && (
          <div className="bg-red-50 border border-red-200 p-4 rounded-lg">
            <div className="flex items-start gap-3">
              <div className="text-red-500 text-xl">⚠️</div>
              <div className="flex-1">
                <div className="text-base font-semibold text-red-800">
                  {t('large_gaps_found', { count: analysis.largeGaps.length, threshold: gapThreshold })}
                </div>
                <details className="mt-2">
                  <summary className="cursor-pointer text-sm text-red-700 hover:underline">{t('view_details')}</summary>
                  <div className="bg-white rounded border p-3 max-h-32 overflow-y-auto mt-2">
                    <div className="space-y-2">
                      {analysis.largeGaps.map((gap, index) => (
                        <div key={index} className="flex justify-between items-center p-2 hover:bg-red-50 rounded">
                          <span className="text-red-700 text-sm">
                            {t('gap_interval', { number: index + 1, start: formatTime(gap.start), end: formatTime(gap.end) })}
                          </span>
                          <span className="text-red-600 bg-red-100 px-3 py-1 rounded-full text-xs font-semibold">
                            {formatTime(gap.duration)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </details>
              </div>
            </div>
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-background p-2">
      <div className="w-full px-6 space-y-6">
        <div className="text-center space-y-2">
          <h1 className="text-3xl font-bold">{t('app_title')}</h1>
          <p className="text-muted-foreground">
            {t('app_subtitle')}
          </p>
        </div>

        <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
          <TabsList className="grid w-full grid-cols-5">
            <TabsTrigger value="split">{t('tab_split')}</TabsTrigger>
            <TabsTrigger value="history">{t('tab_history')}</TabsTrigger>
            <TabsTrigger value="manage">{t('tab_manage')}</TabsTrigger>
            <TabsTrigger value="merge">{t('tab_merge')}</TabsTrigger>
            <TabsTrigger value="config">{t('tab_config')}</TabsTrigger>
          </TabsList>

          <TabsContent value="history" className="space-y-4">
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <div>
                    <CardTitle className="flex items-center gap-2">
                      <History className="h-5 w-5" />
                      {t('history_title')}
                    </CardTitle>
                    <CardDescription>
                      {t('history_desc')}
                    </CardDescription>
                  </div>
                  {historyProjects.length > 0 && (
                    <div className="flex items-center gap-2">
                      <Button 
                        size="sm" 
                        variant="outline" 
                        onClick={() => setIsBatchMode(!isBatchMode)}
                        className="flex items-center gap-2"
                      >
                        {isBatchMode ? t('exit_batch_mode') : t('batch_mode')}
                      </Button>
                      
                      <Button 
                        size="sm" 
                        variant="outline" 
                        onClick={refreshAllProjectsValidity}
                        disabled={loadingHistory}
                        className="flex items-center gap-2"
                      >
                        <Clock className="h-4 w-4" />
                        {loadingHistory ? t('scanning_filesystem') : t('refresh')}
                      </Button>
                    </div>
                  )}
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                {loadingHistory && (
                  <div className="text-center py-4">
                    <div className="text-sm text-muted-foreground">{t('loading_projects')}</div>
                  </div>
                )}
                
                {historyProjects.length === 0 && !loadingHistory ? (
                  <div className="text-center text-muted-foreground py-8">
                    <History className="h-12 w-12 mx-auto mb-2 opacity-50" />
                    <p>{t('history_empty')}</p>
                    <p className="text-sm mt-1">{t('history_empty_tip')}</p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <h4 className="font-semibold">{t('project_list', { count: historyProjects.length })}</h4>
                      <div className="flex items-center gap-2 text-xs text-muted-foreground">
                        <div className="flex items-center gap-1">
                          <div className="w-2 h-2 bg-green-500 rounded-full"></div>
                          <span>{'>'} 90%</span>
                        </div>
                        <div className="flex items-center gap-1">
                          <div className="w-2 h-2 bg-yellow-500 rounded-full"></div>
                          <span>50-90%</span>
                        </div>
                        <div className="flex items-center gap-1">
                          <div className="w-2 h-2 bg-red-500 rounded-full"></div>
                          <span>{'<'} 50%</span>
                        </div>
                        <div className="flex items-center gap-1">
                          <div className="w-2 h-2 bg-gray-400 rounded-full"></div>
                          <span>{t('not_started_label')}</span>
                        </div>
                      </div>
                    </div>
                    
                    {/* 批量操作控制栏 */}
                    {isBatchMode && (
                      <div className="bg-blue-50 border border-blue-200 rounded-lg p-3">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-3">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={toggleSelectAll}
                              className="flex items-center gap-2"
                            >
                              {selectedProjects.size === historyProjects.length ? t('deselect_all') : t('select_all')}
                            </Button>
                            <span className="text-sm text-blue-700">
                              {t('selected_projects', { count: selectedProjects.size, total: historyProjects.length })}
                            </span>
                          </div>
                          
                          {selectedProjects.size > 0 && (
                            <Button
                              size="sm"
                              variant="destructive"
                              onClick={handleBatchDelete}
                              disabled={loadingHistory}
                              className="flex items-center gap-2"
                            >
                              <Trash2 className="h-4 w-4" />
                              {t('delete_selected', { count: selectedProjects.size })}
                            </Button>
                          )}
                        </div>
                      </div>
                    )}
                    
                    <div className="grid gap-3 max-h-96 overflow-y-auto">
                      {historyProjects.map((project) => {
                        const statusColor = 
                          project.coveragePercent > 90 ? 'bg-green-500' :
                          project.coveragePercent > 50 ? 'bg-yellow-500' :
                          project.processedChunks > 0 ? 'bg-red-500' : 'bg-gray-400'
                        
                        return (
                          <div key={project.id} className="border rounded-lg p-4 space-y-3 hover:shadow-md transition-shadow">
                            {/* 项目头部信息 */}
                            <div className="flex items-start justify-between">
                              <div className="flex-1 flex items-start gap-3">
                                {/* 批量模式选择框 */}
                                {isBatchMode && (
                                  <input
                                    type="checkbox"
                                    checked={selectedProjects.has(project.id)}
                                    onChange={() => toggleProjectSelection(project.id)}
                                    className="mt-1 rounded border-input"
                                  />
                                )}
                                
                                <div className="flex-1">
                                  <div className="flex items-center gap-2 mb-1">
                                    <div className={`w-3 h-3 rounded-full ${statusColor}`} />
                                    <h5 className="font-medium text-lg">{project.name}</h5>
                                    {!project.isValid && (
                                      <Badge variant="destructive" className="text-xs">{t('file_missing')}</Badge>
                                    )}
                                  </div>
                                  <div className="text-sm text-muted-foreground space-y-1">
                                    <div className="flex items-center gap-2">
                                      <Clock className="h-3 w-3" />
                                      <span>{new Date(project.createdAt).toLocaleString('zh-CN')}</span>
                                    </div>
                                    <div>{t('original_file')}: {project.sourceFile}</div>
                                    <div className="font-mono text-xs">{project.outputDir}</div>
                                  </div>
                                </div>
                              </div>
                              
                              <div className="flex gap-2">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => loadHistoryProject(project)}
                                  disabled={!project.isValid || loadingHistory}
                                >
                                  <FolderOpen className="h-4 w-4 mr-1" />
                                  {t('enter_manage')}
                                </Button>
                                <Button
                                  size="sm"
                                  variant="destructive"
                                  onClick={() => deleteHistoryProject(project.id)}
                                  title={project.isValid ? t('delete_project_permanently') : t('remove_from_history')}
                                >
                                  {project.isValid ? (
                                    <>
                                      <Trash2 className="h-4 w-4 mr-1" />
                                      {t('delete')}
                                    </>
                                  ) : (
                                    <>
                                      <Trash2 className="h-4 w-4" />
                                    </>
                                  )}
                                </Button>
                              </div>
                            </div>
                            
                            {/* 项目统计信息 */}
                            <div className="grid grid-cols-3 gap-4 text-center text-sm">
                              <div>
                                <div className="text-lg font-bold text-blue-600">{project.totalChunks}</div>
                                <div className="text-muted-foreground">{t('total_chunks')}</div>
                              </div>
                              <div>
                                <div className="text-lg font-bold text-green-600">{project.processedChunks}</div>
                                <div className="text-muted-foreground">{t('processed')}</div>
                              </div>
                              <div>
                                <div className="text-lg font-bold text-purple-600">{project.coveragePercent.toFixed(1)}%</div>
                                <div className="text-muted-foreground">{t('avg_coverage')}</div>
                              </div>
                            </div>
                            
                            {/* 进度条 */}
                            <div className="space-y-1">
                              <div className="flex justify-between text-xs text-muted-foreground">
                                <span>{t('progress_label')}</span>
                                <span>{project.processedChunks}/{project.totalChunks}</span>
                              </div>
                              <Progress 
                                value={project.totalChunks > 0 ? (project.processedChunks / project.totalChunks) * 100 : 0} 
                                className="h-2"
                              />
                            </div>
                            
                            {/* 项目状态说明 */}
                            <div className="flex items-center justify-between text-xs">
                              <span className="text-muted-foreground">
                                {project.processedChunks === 0 ? t('not_started_transcription') :
                                 project.processedChunks === project.totalChunks ? t('transcription_completed') :
                                 t('transcribed_n_of_m', { n: project.processedChunks, m: project.totalChunks })}
                              </span>
                              
                              {project.processedChunks > 0 && (
                                <div className="flex items-center gap-1">
                                  <CheckCircle className="h-3 w-3 text-green-500" />
                                  <span className="text-green-600">{t('resumeable')}</span>
                                </div>
                              )}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                    
                    {/* 批量操作提示 */}
                    {historyProjects.length > 0 && (
                      <div className="mt-4 p-3 bg-blue-50 border border-blue-200 rounded">
                        <div className="text-sm text-blue-800">
                          💡 <strong>{t('usage_tips_title_new')}</strong>
                        </div>
                        <ul className="text-xs text-blue-700 mt-1 space-y-1 ml-4">
                          <li>• {t('tip_1_new')}</li>
                          <li>• {t('tip_2_new')}</li>
                          <li>• {t('tip_3_new')}</li>
                          <li>• {t('tip_4_new')}</li>
                        </ul>
                      </div>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="split" className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <FileAudio className="h-5 w-5" />
                  {t('audio_file_split')}
                </CardTitle>
                <CardDescription>
                  {t('split_description')}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="audio-upload">{t('audio_file')}</Label>
                  <div className="flex items-center gap-2">
                    <Input
                      id="audio-upload"
                      type="file"
                      accept="audio/*,video/*"
                      onChange={handleFileUpload}
                      disabled={processing}
                    />
                    <Upload className="h-4 w-4 text-muted-foreground" />
                  </div>
                  {audioFile && (
                    <p className="text-sm text-muted-foreground">
                      {t('selected_file', { name: audioFile.name, size: (audioFile.size / 1024 / 1024).toFixed(2) })}
                    </p>
                  )}
                </div>

                <Button onClick={handleSplitAudio} disabled={!audioFile || processing} className="w-full">
                  {processing ? t('processing') : t('start_split')}
                </Button>

                {processing && (
                  <div className="space-y-2">
                    <Progress value={progress} className="w-full" />
                    <p className="text-sm text-center text-muted-foreground">{t('processing_progress', { progress })}</p>
                    {statusText && (
                      <p className="text-xs text-center text-blue-700 truncate" title={statusText}>
                        {statusText}
                      </p>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="manage" className="space-y-6">
            {/* Prompt管理区域 - 水平布局 */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Edit3 className="h-5 w-5" />
                  {t('prompt_template_management')}
                </CardTitle>
                <CardDescription>
                  {t('prompt_description')}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-6">
                  {/* 现有模板列表 */}
                  <div className="lg:col-span-1 xl:col-span-2">
                    <div className="space-y-2">
                      <Label>{t('existing_templates')}</Label>
                      <div className="grid gap-3 max-h-80 overflow-y-auto md:grid-cols-1 lg:grid-cols-2">
                        {promptTemplates.map((prompt) => (
                          <div key={prompt.id} className="border rounded p-3 space-y-2">
                            <div className="flex items-center justify-between">
                              <span className="font-medium text-sm">{prompt.name}</span>
                              <div className="flex gap-1">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => copyPromptToClipboard(prompt.content)}
                                >
                                  <Copy className="h-3 w-3" />
                                </Button>
                                {!prompt.isDefault && (
                                  <>
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      onClick={() => setEditingPrompt(prompt.id)}
                                    >
                                      <Edit3 className="h-3 w-3" />
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="destructive"
                                      onClick={() => deletePrompt(prompt.id)}
                                    >
                                      {t('delete')}
                                    </Button>
                                  </>
                                )}
                              </div>
                            </div>
                            {editingPrompt === prompt.id ? (
                              <div className="space-y-2">
                                <Textarea
                                  defaultValue={prompt.content}
                                  onBlur={(e) => updatePrompt(prompt.id, e.target.value)}
                                  className="min-h-[80px] text-sm"
                                />
                                <Button
                                  size="sm"
                                  onClick={() => setEditingPrompt(null)}
                                >
                                  {t('edit_done')}
                                </Button>
                              </div>
                            ) : (
                              <p className="text-xs text-muted-foreground line-clamp-3">
                                {prompt.content}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* 添加新模板 */}
                  <div className="lg:col-span-1 xl:col-span-1">
                    <div className="space-y-3">
                      <Label>{t('add_new_template')}</Label>
                      <Input
                        placeholder={t('template_name_placeholder')}
                        value={newPromptName}
                        onChange={(e) => setNewPromptName(e.target.value)}
                      />
                      <Textarea
                        placeholder={t('template_content_placeholder')}
                        value={newPromptContent}
                        onChange={(e) => setNewPromptContent(e.target.value)}
                        className="min-h-[120px]"
                      />
                      <Button onClick={savePrompt} className="w-full">
                        <Save className="h-4 w-4 mr-2" />
                        {t('save_template')}
                      </Button>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* 音频块管理区域 - 全宽度布局 */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <FolderOpen className="h-5 w-5" />
                  {t('audio_chunk_management')}
                </CardTitle>
                <CardDescription>
                  {t('chunk_management_description')}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                {/* 操作说明（仅在音频块管理页面显示一次） */}
                <div className="bg-blue-50 border border-blue-200 rounded-lg p-3 md:p-4">
                  <div className="text-xs md:text-sm text-blue-800 leading-6">
                    <span className="font-semibold">{t('operation_instructions')}</span>
                    {t('operation_instructions_content')}
                    <br />
                    <span className="font-semibold">{t('keyboard_shortcuts')}</span>
                    {t('keyboard_shortcuts_content')}
                    <br />
                    <span className="font-semibold">{t('smart_display')}</span>
                    {t('smart_display_content')}
                    <br />
                    <span className="font-semibold">{t('audio_playback')}</span>
                    {t('audio_playback_content')}
                  </div>
                </div>

                {/* 基本信息区域 */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  {/* 输出目录显示 */}
                  {currentChunkDir && (
                    <div className="space-y-2">
                      <Label>{t('audio_chunk_location')}</Label>
                      <div className="p-3 bg-muted rounded text-sm font-mono break-all">
                        {currentChunkDir}
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => navigator.clipboard.writeText(currentChunkDir)}
                      >
                        <Copy className="h-4 w-4 mr-2" />
                        {t('copy_path')}
                      </Button>
                    </div>
                  )}

                  {/* 当前选择的Prompt */}
                  <div className="space-y-2">
                    <Label>{t('select_prompt_template')}</Label>
                    <select
                      className="w-full px-3 py-2 border border-input bg-background rounded-md"
                      value={selectedPrompt}
                      onChange={(e) => setSelectedPrompt(e.target.value)}
                    >
                      {promptTemplates.map((prompt) => (
                        <option key={prompt.id} value={prompt.id}>
                          {prompt.name}
                        </option>
                      ))}
                    </select>
                    {selectedPrompt && (
                      <div className="p-3 bg-muted rounded text-sm max-h-20 overflow-y-auto">
                        {promptTemplates.find(p => p.id === selectedPrompt)?.content}
                      </div>
                    )}
                  </div>
                </div>

                {/* 音频块列表和SRT输入 */}
                {result?.chunks && (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <Label className="text-lg font-semibold">{t('chunk_srt_management')}</Label>
                      <div className="flex items-center gap-3">
                        <Label className="text-sm">{t('gap_detection_threshold')}</Label>
                        <Input
                          type="number"
                          min="5"
                          max="300"
                          value={gapThreshold}
                          onChange={(e) => setGapThreshold(Number.parseInt(e.target.value) || 30)}
                          className="w-20 h-8"
                        />
                        <span className="text-sm text-gray-500">{t('seconds')}</span>
                        <Button size="sm" onClick={saveAllSRTData}>
                          <Save className="h-4 w-4 mr-2" />
                          {t('save_data')}
                        </Button>
                        {/* 添加合并SRT字幕按钮 */}
                        {Object.keys(chunkSRTData).filter(key => chunkSRTData[key].trim()).length > 0 && (
                          <Button 
                            size="sm" 
                            onClick={handleQuickMergeSRT}
                            disabled={processing}
                            className="bg-green-600 hover:bg-green-700 text-white"
                          >
                            <FileText className="h-4 w-4 mr-2" />
                            {processing ? t('merging') : t('merge_to_complete')}
                          </Button>
                        )}
                      </div>
                    </div>
                    
                    {/* 整体统计面板 */}
                    {Object.keys(srtAnalytics).length > 0 && (
                      <div className="p-4 bg-gradient-to-r from-blue-50 to-indigo-50 border border-blue-200 rounded-lg">
                        <div className="text-base font-semibold text-blue-800 mb-3 flex items-center gap-2">
                          <span>📊</span> {t('transcription_completion_stats')}
                        </div>
                        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-4">
                          <div className="text-center p-3 bg-white rounded-lg shadow-sm">
                            <div className="text-2xl font-bold text-blue-600">
                              {Math.round(
                                Object.values(srtAnalytics).reduce((sum, analysis) => sum + analysis.coveragePercent, 0) / 
                                Object.values(srtAnalytics).length
                              )}%
                            </div>
                            <div className="text-sm text-blue-700 mt-1">{t('average_coverage_rate')}</div>
                          </div>
                          <div className="text-center p-3 bg-white rounded-lg shadow-sm">
                            <div className="text-2xl font-bold text-green-600">
                              {Object.values(srtAnalytics).filter(a => a.coveragePercent > 90).length}
                            </div>
                            <div className="text-sm text-green-700 mt-1">{t('high_completion_chunks')}</div>
                          </div>
                          <div className="text-center p-3 bg-white rounded-lg shadow-sm">
                            <div className="text-2xl font-bold text-red-600">
                              {Object.values(srtAnalytics).reduce((sum, analysis) => sum + analysis.largeGaps.length, 0)}
                            </div>
                            <div className="text-sm text-red-700 mt-1">{t('total_large_gaps_count')}</div>
                          </div>
                          <div className="text-center p-3 bg-white rounded-lg shadow-sm">
                            <div className="text-2xl font-bold text-gray-600">
                              {Object.keys(srtAnalytics).length}/{result.chunks.length}
                            </div>
                            <div className="text-sm text-gray-700 mt-1">{t('analyzed_chunks_count')}</div>
                          </div>
                        </div>
                        
                        {/* 合并准备状态提示 */}
                        <div className="bg-white rounded-lg p-3 border-l-4 ${
                          Object.keys(chunkSRTData).filter(key => chunkSRTData[key].trim()).length >= result.chunks.length * 0.8 
                            ? 'border-green-500 bg-green-50'
                            : Object.keys(chunkSRTData).filter(key => chunkSRTData[key].trim()).length > 0
                            ? 'border-yellow-500 bg-yellow-50'
                            : 'border-gray-300 bg-gray-50'
                        }">
                          <div className="flex items-center justify-between">
                            <div>
                              <div className="text-sm font-medium text-gray-800">
                                {t('merge_preparation_status_text_new', { 
                                  count: Object.keys(chunkSRTData).filter(key => chunkSRTData[key].trim()).length,
                                  total: result.chunks.length 
                                })}
                              </div>
                              <div className="text-xs text-gray-600 mt-1">
                                {Object.keys(chunkSRTData).filter(key => chunkSRTData[key].trim()).length >= result.chunks.length * 0.8 
                                  ? t('can_start_merge_new')
                                  : Object.keys(chunkSRTData).filter(key => chunkSRTData[key].trim()).length > 0
                                  ? t('suggest_add_more_new')
                                  : t('please_add_srt_first_new')
                                }
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
                    
                    {/* 合并进度指示器 */}
                    {processing && activeTab === "manage" && (
                      <div className="mt-4 p-4 bg-blue-50 border border-blue-200 rounded-lg">
                        <div className="flex items-center gap-3 mb-3">
                          <FileText className="h-5 w-5 text-blue-600" />
                          <span className="text-base font-semibold text-blue-800">{t('merging_srt_progress')}</span>
                        </div>
                        <Progress value={progress} className="w-full mb-2" />
                        <p className="text-sm text-center text-blue-700">{t('merge_progress_percent', { progress: progress.toFixed(1) })}</p>
                      </div>
                    )}
                    
                    {/* 音频块列表 - 单行布局，每个音频块占一整行 */}
                    <div className="space-y-8">
                      {result.chunks.map((chunk) => {
                        const chunkAnalysis = srtAnalytics[chunk.idx.toString()]
                        
                        return (
                          <div key={chunk.idx} className="border rounded-xl p-8 bg-white shadow-lg hover:shadow-xl transition-all duration-300 w-full">
                            {/* 音频块头部 */}
                            <div className="flex items-center justify-between mb-8">
                              <div className="flex items-center gap-6">
                                <span className="font-bold text-2xl text-gray-800">
                                  {t('audio_chunk_number', { number: chunk.idx })}
                                </span>
                                <span className="text-lg text-gray-600 bg-gray-100 px-4 py-2 rounded-xl font-medium">
                                  {t('chunk_duration_seconds', { duration: Math.round(chunk.duration_ms / 1000) })}
                                </span>
                                {chunkAnalysis && (
                                  <div className="flex items-center gap-4">
                                    <div className={`w-5 h-5 rounded-full ${
                                      chunkAnalysis.largeGaps.length > 0 ? 'bg-red-500' : 
                                      chunkAnalysis.coveragePercent > 90 ? 'bg-green-500' :
                                      chunkAnalysis.coveragePercent > 50 ? 'bg-yellow-500' : 'bg-gray-400'
                                    }`} />
                                    <span className="text-lg font-semibold text-gray-700">
                                      {t('coverage_percentage', { coverage: chunkAnalysis.coveragePercent.toFixed(1) })}
                                    </span>
                                  </div>
                                )}
                              </div>
                              <div className="flex items-center gap-4">
                                <Button
                                  size="default"
                                  variant="outline"
                                  onClick={() => downloadFile(chunk.file, `chunk_${chunk.idx}.${config.audio_format}`)}
                                  className="flex items-center gap-2 px-6 py-3"
                                >
                                  <Download className="h-5 w-5" />
                                  {t('download_audio_chunk')}
                                </Button>
                              </div>
                            </div>
                            
                            {/* 主要内容区域 - 上下布局，让时间轴占满整行 */}
                            <div className="space-y-8">
                              {/* 上方: 交互式时间轴可视化 - 占满整行 */}
                              <div className="w-full">
                                <div className="flex items-center justify-between mb-4">
                                  <Label className="text-lg font-semibold">{t('interactive_analysis_timeline')}</Label>
                                  {/* 检查当前音频块是否有SRT数据，有数据就显示按钮 */}
                                  {(() => {
                                    const chunkId = chunk.idx.toString()
                                    const currentSRTContent = chunkSRTData[chunkId]
                                    const hasSRTContent = currentSRTContent && currentSRTContent.trim()
                                    
                                    return hasSRTContent && (
                                    <Button
                                      size="sm"
                                      variant={timelineVisibility[chunkId] ? "default" : "outline"}
                                      onClick={() => {
                                        const isCurrentlyVisible = timelineVisibility[chunkId]
                                                      
                                        if (!isCurrentlyVisible) {
                                          // 打开时重新分析SRT数据
                                          console.log(`打开时间轴，重新分析音频块 ${chunk.idx} 的SRT数据`)
                                          
                                          // 直接重新分析当前SRT数据
                                          if (currentSRTContent && currentSRTContent.trim()) {
                                            const chunkInfo = result?.chunks?.find(c => c.idx.toString() === chunkId)
                                            if (chunkInfo) {
                                              const analysis = analyzeSRT(currentSRTContent, chunkInfo.duration_ms)
                                              setSrtAnalytics(prev => ({
                                                ...prev,
                                                [chunkId]: analysis
                                              }))
                                              console.log(`重新分析音频块 ${chunkId} 完成:`, {
                                                覆盖率: analysis.coveragePercent.toFixed(1) + '%',
                                                字幕段数: analysis.segments.length
                                              })
                                            }
                                          } else {
                                            // 如果没有SRT数据，尝试从文件系统加载
                                            if (currentChunkDir) {
                                              loadSRTData(currentChunkDir)
                                            }
                                          }
                                        }
                                                      
                                        // 切换当前音频块的时间轴显示状态
                                        setTimelineVisibility(prev => ({
                                          ...prev,
                                          [chunkId]: !isCurrentlyVisible
                                        }))
                                      }}
                                      className="flex items-center gap-2"
                                    >
                                      {timelineVisibility[chunkId] ? (
                                        <>
                                          <span>👁️</span>
                                          {t('hide_timeline')}
                                        </>
                                      ) : (
                                        <>
                                          <span>📊</span>
                                          {t('show_timeline')}
                                        </>
                                      )}
                                    </Button>
                                  )})()}
                                </div>
                                              
                                {/* 根据状态显示不同内容 */}
                                {!chunkAnalysis ? (
                                  // 情况1: 没有SRT内容
                                  <div className="w-full min-h-[300px] flex items-center justify-center bg-gradient-to-br from-gray-50 to-gray-100 rounded-xl border-2 border-dashed border-gray-300">
                                    <div className="text-center text-gray-500 p-12">
                                      <div className="text-6xl mb-4">📈</div>
                                      <div className="text-xl font-medium mb-2">{t('waiting_srt_content')}</div>
                                      <div className="text-base text-gray-400">{t('paste_srt_timeline_hint')}</div>
                                    </div>
                                  </div>
                                ) : timelineVisibility[chunk.idx.toString()] ? (
                                  // 情况2: 有SRT内容且时间轴展开
                                  <div>
                                    <TimelineVisualization 
                                      analysis={chunkAnalysis} 
                                      chunkId={chunk.idx.toString()}
                                    />
                                  </div>
                                ) : (
                                  // 情况3: 有SRT内容但时间轴折叠
                                  <div className="w-full min-h-[120px] flex items-center justify-center bg-gradient-to-br from-blue-50 to-blue-100 rounded-xl border-2 border-dashed border-blue-300">
                                    <div className="text-center text-blue-600 p-8">
                                      <div className="text-4xl mb-3">📊</div>
                                      <div className="text-lg font-medium mb-2">{t('timeline_collapsed')}</div>
                                      <div className="text-base text-blue-500">{t('click_show_timeline_hint')}</div>
                                      <div className="text-sm text-blue-400 mt-2">
                                        {t('coverage_percentage', { coverage: chunkAnalysis.coveragePercent.toFixed(1) })} • 
                                        {chunkAnalysis.segments.length} {t('subtitle_segments')}
                                      </div>
                                    </div>
                                  </div>
                                )}
                              </div>
                              
                              {/* 下方: SRT输入区域 */}
                              <div className="w-full">
                                <div className="flex items-center justify-between mb-4">
                                  <Label className="text-lg font-semibold">{t('paste_ai_generated_srt')}</Label>
                                  <span className="text-sm text-gray-500 bg-gray-100 px-3 py-1 rounded-full">{t('supports_standard_ai_formats')}</span>
                                </div>
                                
                                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                                  {/* SRT输入框 */}
                                  <div className="space-y-4">
                                    <Textarea
                                      placeholder={t('srt_input_placeholder')}
                                      value={chunkSRTData[chunk.idx.toString()] || ""}
                                      onChange={(e) => updateChunkSRT(chunk.idx.toString(), e.target.value)}
                                      className="min-h-[300px] text-sm font-mono resize-y border-2 focus:border-blue-500 transition-colors"
                                    />
                                  </div>
                                  
                                  {/* 文件信息和统计 */}
                                  <div className="space-y-4">
                                    {/* 文件信息 */}
                                    <div className="text-sm text-muted-foreground bg-gray-50 p-4 rounded-xl border">
                                      <span className="font-medium">{t('file_path_label')}</span>
                                      <div className="mt-2 font-mono text-xs break-all bg-white p-2 rounded border">{chunk.file}</div>
                                    </div>
                                    
                                    {/* 快速统计信息 */}
                                    {chunkAnalysis && (
                                      <div className="bg-blue-50 border border-blue-200 rounded-xl p-4">
                                        <div className="text-base font-semibold text-blue-800 mb-3">{t('quick_statistics')}</div>
                                        <div className="grid grid-cols-2 gap-3 text-sm">
                                          <div>
                                            <div className="font-medium text-gray-700">{t('coverage_rate')}</div>
                                            <div className="text-lg font-bold text-blue-600">{chunkAnalysis.coveragePercent.toFixed(1)}%</div>
                                          </div>
                                          <div>
                                            <div className="font-medium text-gray-700">{t('subtitle_segment_count')}</div>
                                            <div className="text-lg font-bold text-green-600">{chunkAnalysis.segments.length}</div>
                                          </div>
                                          <div>
                                            <div className="font-medium text-gray-700">{t('large_gaps_count')}</div>
                                            <div className="text-lg font-bold text-red-600">{chunkAnalysis.largeGaps.length}</div>
                                          </div>
                                          <div>
                                            <div className="font-medium text-gray-700">{t('total_duration_label')}</div>
                                            <div className="text-lg font-bold text-purple-600">{formatTime(chunkAnalysis.totalDuration)}</div>
                                          </div>
                                        </div>
                                      </div>
                                    )}
                                  </div>
                                </div>
                              </div>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )}

                {!result?.chunks && (
                  <div className="text-center text-muted-foreground py-12">
                    <FileAudio className="h-16 w-16 mx-auto mb-4 opacity-50" />
                    <p className="text-lg font-medium mb-2">{t('no_chunks_message')}</p>
                    <p className="text-sm text-gray-500">{t('no_chunks_instruction')}</p>
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="merge" className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <FileText className="h-5 w-5" />
                  {t('srt_subtitle_merge')}
                </CardTitle>
                <CardDescription>
                  {t('merge_description')}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="chunks-dir">{t('chunk_directory_path')}</Label>
                  <Input
                    id="chunks-dir"
                    type="text"
                    placeholder={t('directory_placeholder')}
                    value={chunksDir}
                    onChange={(e) => setChunksDir(e.target.value)}
                    disabled={processing}
                  />
                  <p className="text-sm text-muted-foreground">
                    {t('directory_instruction')}
                  </p>
                </div>

                <Button onClick={handleMergeSRT} disabled={!chunksDir || processing} className="w-full">
                  {processing ? t('merging_in_progress') : t('merge_srt_button_new')}
                </Button>

                {processing && (
                  <div className="space-y-2">
                    <Progress value={progress} className="w-full" />
                    <p className="text-sm text-center text-muted-foreground">{t('merge_progress_percent_new', { progress })}</p>
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="config" className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Settings className="h-5 w-5" />
                  {t('processing_configuration')}
                </CardTitle>
                <CardDescription>{t('config_description_text')}</CardDescription>
              </CardHeader>
              <CardContent className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="target-sr">{t('target_sample_rate_hz_new')}</Label>
                  <Input
                    id="target-sr"
                    type="number"
                    value={config.target_sr}
                    onChange={(e) => setConfig({ ...config, target_sr: Number.parseInt(e.target.value) })}
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="target-channels">{t('target_channels_count')}</Label>
                  <Input
                    id="target-channels"
                    type="number"
                    min="1"
                    max="2"
                    value={config.target_channels}
                    onChange={(e) => setConfig({ ...config, target_channels: Number.parseInt(e.target.value) })}
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="audio-format">{t('audio_format_label_new')}</Label>
                  <select
                    id="audio-format"
                    className="w-full px-3 py-2 border border-input bg-background rounded-md"
                    value={config.audio_format}
                    onChange={(e) => setConfig({ ...config, audio_format: e.target.value })}
                  >
                    <option value="wav">WAV</option>
                    <option value="mp3">MP3</option>
                    <option value="ogg">OGG</option>
                  </select>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="audio-bitrate">{t('audio_bitrate_label_new')}</Label>
                  <Input
                    id="audio-bitrate"
                    type="text"
                    value={config.audio_bitrate}
                    onChange={(e) => setConfig({ ...config, audio_bitrate: e.target.value })}
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="max-chunk-duration">{t('max_chunk_duration_seconds_new')}</Label>
                  <Input
                    id="max-chunk-duration"
                    type="number"
                    value={config.max_chunk_duration_s}
                    onChange={(e) => setConfig({ ...config, max_chunk_duration_s: Number.parseInt(e.target.value) })}
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="min-silence">{t('min_silence_duration_ms_new')}</Label>
                  <Input
                    id="min-silence"
                    type="number"
                    value={config.min_silence_duration_ms}
                    onChange={(e) => setConfig({ ...config, min_silence_duration_ms: Number.parseInt(e.target.value) })}
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="max-workers">{t('max_workers_count')}</Label>
                  <Input
                    id="max-workers"
                    type="number"
                    min="1"
                    max="8"
                    value={config.max_workers}
                    onChange={(e) => setConfig({ ...config, max_workers: Number.parseInt(e.target.value) })}
                  />
                </div>

                <div className="flex items-center space-x-2">
                  <input
                    id="enable-parallel"
                    type="checkbox"
                    checked={config.enable_parallel}
                    onChange={(e) => setConfig({ ...config, enable_parallel: e.target.checked })}
                    className="rounded border-input"
                  />
                  <Label htmlFor="enable-parallel">{t('enable_parallel_processing_new')}</Label>
                </div>
                
                {/* 保存配置按钮区域 - 占满一整行 */}
                <div className="col-span-full pt-6 border-t">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-4">
                      <Button 
                        onClick={saveConfig}
                        disabled={configSaving}
                        className="flex items-center gap-2 px-6 py-2"
                      >
                        <Save className="h-4 w-4" />
                        {configSaving ? t('saving_config') : t('save_config_button')}
                      </Button>
                      
                      {/* 保存状态显示 */}
                      {configSaveMessage && (
                        <span className={`text-sm px-3 py-1 rounded-full ${
                          configSaveMessage.includes('成功') 
                            ? 'text-green-700 bg-green-100' 
                            : 'text-red-700 bg-red-100'
                        }`}>
                          {configSaveMessage}
                        </span>
                      )}
                    </div>
                    
                    <div className="text-sm text-gray-500">
                      {t('config_auto_load_tip')}
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>

        {/* 仅在对应页面显示对应结果卡片 */}
        {result && resultType === 'split' && activeTab === 'split' && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                {result.success ? <Badge variant="default">{t('success_badge_new')}</Badge> : <Badge variant="destructive">{t('error_badge_new')}</Badge>}
                {t('split_result_title_new')}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {result.success ? (
                <div className="space-y-4">
                  <Alert>
                    <AlertDescription>{result.message}</AlertDescription>
                  </Alert>

                  {result.chunks && (
                    <div className="space-y-2">
                      <h4 className="font-semibold">{t('generated_audio_chunks_new', { count: result.chunks.length })}</h4>
                      <div className="grid gap-2 max-h-60 overflow-y-auto md:grid-cols-2 lg:grid-cols-3">
                        {result.chunks.map((chunk) => (
                          <div key={chunk.idx} className="flex items-center justify-between p-2 border rounded">
                            <div className="flex-1">
                              <span className="font-mono text-sm">
                                {t('audio_chunk_duration_new', { idx: chunk.idx, duration: Math.round(chunk.duration_ms / 1000) })}
                              </span>
                            </div>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => downloadFile(chunk.file, `chunk_${chunk.idx}.${config.audio_format}`)}
                            >
                              <Download className="h-4 w-4" />
                            </Button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <Alert variant="destructive">
                  <AlertDescription>{result.message}</AlertDescription>
                </Alert>
              )}
            </CardContent>
          </Card>
        )}

        {result && resultType === 'merge' && activeTab === 'merge' && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                {result.success ? <Badge variant="default">{t('success_badge_new')}</Badge> : <Badge variant="destructive">{t('error_badge_new')}</Badge>}
                {t('merge_result_title_new')}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {result.success ? (
                <div className="space-y-4">
                  <Alert>
                    <AlertDescription>{result.message}</AlertDescription>
                  </Alert>

                  {result.merged_file && (
                    <div className="space-y-2">
                      <h4 className="font-semibold">{t('merged_srt_file_label')}</h4>
                      <Button onClick={() => downloadFile(result.merged_file!, "merged.srt")} className="w-full">
                        <Download className="h-4 w-4 mr-2" />
                        {t('download_merged_srt_button_new')}
                      </Button>
                    </div>
                  )}

                  {result.statistics && (
                    <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-4 gap-4">
                      <div className="text-center">
                        <div className="text-2xl font-bold">{result.statistics.total_chunks}</div>
                        <div className="text-sm text-muted-foreground">{t('total_chunks_label_new')}</div>
                      </div>
                      <div className="text-center">
                        <div className="text-2xl font-bold">{result.statistics.processed_chunks}</div>
                        <div className="text-sm text-muted-foreground">{t('processed_label_new')}</div>
                      </div>
                      <div className="text-center">
                        <div className="text-2xl font-bold">{result.statistics.missing_chunks}</div>
                        <div className="text-sm text-muted-foreground">{t('missing_label_new')}</div>
                      </div>
                      <div className="text-center">
                        <div className="text-2xl font-bold">{result.statistics.total_subtitles}</div>
                        <div className="text-sm text-muted-foreground">{t('subtitles_count_label_new')}</div>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <Alert variant="destructive">
                  <AlertDescription>{result.message}</AlertDescription>
                </Alert>
              )}
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  )
}
