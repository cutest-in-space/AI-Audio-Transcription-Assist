"use client"

import React, { createContext, useContext, useEffect, useMemo, useState } from "react"

export type Lang = "zh" | "en"

type Dict = Record<string, { zh: string; en: string }>

// Centralized dictionary. Add keys as needed.
const dict: Dict = {
  app_title: { zh: "音频处理工具", en: "Audio Processing Tool" },
  app_subtitle: { zh: "使用先进的VAD检测技术分割音频文件并合并SRT字幕", en: "Split audio with VAD and merge SRT subtitles" },
  tab_split: { zh: "音频分割", en: "Split" },
  tab_history: { zh: "历史记录", en: "History" },
  tab_manage: { zh: "音频块管理", en: "Chunks" },
  tab_merge: { zh: "字幕合并", en: "Merge SRT" },
  tab_config: { zh: "配置设置", en: "Settings" },
  history_title: { zh: "历史音频处理记录", en: "Audio Processing History" },
  history_desc: { zh: "查看和管理之前处理过的音频项目，可以直接进入音频块管理界面", en: "View and manage processed projects; open chunk manager directly." },
  history_empty: { zh: "暂无历史处理记录", en: "No history yet" },
  history_empty_tip: { zh: "完成音频分割后，项目会自动保存到历史记录", en: "After splitting audio, the project will be saved to history." },
  enter_manage: { zh: "进入管理", en: "Manage" },
  file_missing: { zh: "文件缺失", en: "Missing" },
  total_chunks: { zh: "总音频块", en: "Total Chunks" },
  processed: { zh: "已处理", en: "Processed" },
  avg_coverage: { zh: "平均覆盖率", en: "Avg. Coverage" },
  progress_label: { zh: "处理进度", en: "Progress" },
  not_started_transcription: { zh: "未开始转录", en: "Not started" },
  transcription_completed: { zh: "转录完成", en: "Completed" },
  transcribed_n_of_m: { zh: "已转录 {n} / {m} 个音频块", en: "Transcribed {n} / {m} chunks" },
  quick_merge_need_project: { zh: "请先进行音频分割或加载历史项目", en: "Please split audio or load a history project first." },
  quick_merge_need_srt: { zh: "请先为音频块添加SRT字幕内容", en: "Please add SRT content for chunks first." },
  data_saved: { zh: "数据已保存", en: "Data saved" },
  diagnose_hint: { zh: "诊断信息已输出到控制台，请按F12查看", en: "Diagnostics printed to console; press F12 to view." },
  status_refresh_done: { zh: "项目状态刷新完成\n\n有效项目: {valid}\n无效项目: {invalid}", en: "Project status refreshed\n\nValid: {valid}\nInvalid: {invalid}" },
  status_refresh_failed: { zh: "刷新项目状态失败，请检查网络连接", en: "Failed to refresh project status. Please check network." },
  load_history_failed: { zh: "加载项目失败", en: "Failed to load project" },
  uploading_preparing: { zh: "正在上传并准备处理...", en: "Uploading and preparing..." },
  merge_success_message: { zh: "字幕合并成功！\n\n✅ 保存了 {saved} 个SRT文件\n✅ 输出文件: {file}\n\n已自动切换到\"字幕合并\"页面，可直接下载完整的SRT文件", en: "SRT merged successfully!\n\n✅ Saved {saved} SRT files\n✅ Output: {file}\n\nSwitched to 'Merge SRT' tab for download." },
  merge_failed: { zh: "字幕合并失败: {msg}", en: "Merge failed: {msg}" },
  merge_error: { zh: "合并过程中发生错误: {msg}", en: "Error during merge: {msg}" },
  start: { zh: "开始", en: "Start" },
  end: { zh: "结束", en: "End" },
  jump_to_issue: { zh: "跳转到问题区域:", en: "Jump to issue area:" },
  play: { zh: "▶️ 播放", en: "▶️ Play" },
  pause: { zh: "⏸️ 暂停", en: "⏸️ Pause" },
  stop: { zh: "⏹️ 停止", en: "⏹️ Stop" },
  refresh: { zh: "刷新状态", en: "Refresh" },
  checking: { zh: "检查中...", en: "Checking..." },
  loading_projects: { zh: "加载项目中...", en: "Loading projects..." },
  scanning_filesystem: { zh: "扫描文件系统中...", en: "Scanning filesystem..." },
  filesystem_scan_complete: { zh: "文件系统扫描完成", en: "Filesystem scan complete" },
  new_projects_found: { zh: "发现新项目", en: "New projects found" },
  project_list: { zh: "项目列表 ({count} 个)", en: "Project List ({count} items)" },
  loading: { zh: "加载中...", en: "Loading..." },
  diagnose: { zh: "🔍 诊断", en: "🔍 Diagnose" },
  gap_n: { zh: "区间{n}", en: "Gap {n}" },
  confirm_merge: { zh: "将合并当前音频块的SRT字幕数据为完整的字幕文件。\n\n当前有 {n}/{m} 个音频块包含SRT数据。\n\n确认继续吗？", en: "Merge current chunk SRT data into a full subtitle file.\n\nCurrently {n}/{m} chunks have SRT data.\n\nContinue?" },
  original_file: { zh: "原文件", en: "Original" },
  resumeable: { zh: "可恢复工作", en: "Resume-able" },
  no_audio_file: { zh: "无音频文件", en: "No audio file" },
  no_audio_element: { zh: "无音频元素", en: "No audio element" },
  http_error_status: { zh: "HTTP错误! 状态: {status}", en: "HTTP error! Status: {status}" },
  no_response_content: { zh: "无响应内容", en: "No response content" },
  save_srt_failed: { zh: "保存SRT数据失败: {msg}", en: "Failed to save SRT data: {msg}" },
  unknown_error: { zh: "未知错误", en: "Unknown error" },
  // Audio Split Tab
  audio_file_split: { zh: "音频文件分割", en: "Audio File Splitting" },
  split_description: { zh: "上传音频文件，使用语音活动检测(VAD)技术智能分割为音频块", en: "Upload audio files and intelligently split them into audio chunks using Voice Activity Detection (VAD) technology" },
  audio_file: { zh: "音频文件", en: "Audio File" },
  selected_file: { zh: "已选择: {name} ({size} MB)", en: "Selected: {name} ({size} MB)" },
  start_split: { zh: "开始分割", en: "Start Split" },
  processing: { zh: "处理中...", en: "Processing..." },
  processing_progress: { zh: "处理进度: {progress}%", en: "Processing: {progress}%" },
  // Prompt Template Management
  prompt_template_management: { zh: "Prompt模板管理", en: "Prompt Template Management" },
  prompt_description: { zh: "管理和编辑转录提示词模板，用于AI音频转录", en: "Manage and edit transcription prompt templates for AI audio transcription" },
  existing_templates: { zh: "现有模板", en: "Existing Templates" },
  add_new_template: { zh: "添加新模板", en: "Add New Template" },
  template_name: { zh: "模板名称", en: "Template Name" },
  template_name_placeholder: { zh: "模板名称", en: "Template name" },
  template_content_placeholder: { zh: "输入提示词内容...", en: "Enter prompt content..." },
  save_template: { zh: "保存模板", en: "Save Template" },
  delete: { zh: "删除", en: "Delete" },
  delete_project_permanently: { zh: "永久删除项目及所有文件", en: "Permanently delete project and all files" },
  remove_from_history: { zh: "从历史记录中移除", en: "Remove from history" },
  project_deleted_successfully: { zh: "项目删除成功", en: "Project deleted successfully" },
  project_delete_failed: { zh: "项目删除失败", en: "Project deletion failed" },
  edit_done: { zh: "完成编辑", en: "Done Editing" },
  default_template_name: { zh: "默认转录提示", en: "Default Transcription Prompt" },
  // Audio Chunk Management
  audio_chunk_management: { zh: "音频块管理与转录可视化", en: "Audio Chunk Management & Transcription Visualization" },
  chunk_management_description: { zh: "查看分割后的音频文件位置，管理每个音频块的SRT字幕并实时分析转录质量", en: "View split audio file locations, manage SRT subtitles for each chunk, and analyze transcription quality in real-time" },
  operation_instructions: { zh: "🎵 操作说明：", en: "🎵 Instructions:" },
  operation_instructions_content: { zh: "点击时间轴任意位置跳转、点击绿色段落跳转到字幕开始、点击红色区域跳转到问题位置", en: "Click anywhere on timeline to jump, click green segments to jump to subtitle start, click red areas to jump to problem areas" },
  keyboard_shortcuts: { zh: "⌨️ 快捷键：", en: "⌨️ Shortcuts:" },
  keyboard_shortcuts_content: { zh: "按 空格键 播放/暂停", en: "Press Spacebar to play/pause" },
  smart_display: { zh: "🔍 智能显示：", en: "🔍 Smart Display:" },
  smart_display_content: { zh: "短字幕段自动放大显示，带有 ! 标记的段落实际时长较长但在时间轴上显示较小", en: "Short subtitle segments are automatically enlarged. Segments with ! markers have longer actual duration but display smaller on timeline" },
  audio_playback: { zh: "🔊 音频播放：", en: "🔊 Audio Playback:" },
  audio_playback_content: { zh: "正在播放真实的音频文件，请检查您的音量设置", en: "Playing actual audio files, please check your volume settings" },
  audio_chunk_location: { zh: "音频块保存位置", en: "Audio Chunk Storage Location" },
  copy_path: { zh: "复制路径", en: "Copy Path" },
  select_prompt_template: { zh: "选择Prompt模板", en: "Select Prompt Template" },
  chunk_srt_management: { zh: "音频块 SRT 管理与可视化分析", en: "Audio Chunk SRT Management & Visual Analysis" },
  gap_detection_threshold: { zh: "间隙检测阈值:", en: "Gap Detection Threshold:" },
  seconds: { zh: "秒", en: "seconds" },
  save_data: { zh: "保存数据", en: "Save Data" },
  no_current_project: { zh: "没有当前项目", en: "No current project" },
  no_srt_data_to_save: { zh: "没有SRT数据可保存", en: "No SRT data to save" },
  save_srt_success: { zh: "成功保存 {count} 个SRT文件", en: "Successfully saved {count} SRT files" },
  merge_to_complete: { zh: "合并成完整字幕", en: "Merge to Complete Subtitles" },
  merging: { zh: "合并中...", en: "Merging..." },
  // Statistics Panel
  transcription_completion_stats: { zh: "📊 转录完成度统计", en: "📊 Transcription Completion Statistics" },
  average_coverage: { zh: "平均覆盖率", en: "Average Coverage" },
  average_coverage_rate: { zh: "平均覆盖率", en: "Average Coverage" },
  completion_over_90: { zh: "完成度> 90%", en: "Completion > 90%" },
  high_completion_chunks: { zh: "完成度> 90%的块数", en: "Chunks with > 90% completion" },
  total_large_gaps: { zh: "大间隙总数", en: "Total Large Gaps" },
  analyzed_chunks: { zh: "已分析块数", en: "Analyzed Chunks" },
  merge_preparation_status: { zh: "合并准备状态:", en: "Merge Preparation Status:" },
  chunks_with_srt: { zh: "{count}/{total} 个音频块有SRT数据", en: "{count}/{total} chunks have SRT data" },
  ready_to_merge: { zh: "✅ 可以开始合并，大部分音频块已有字幕数据", en: "✅ Ready to merge, most chunks have subtitle data" },
  continue_adding_more: { zh: "⚠️ 建议继续添加更多字幕数据后再合并", en: "⚠️ Recommend adding more subtitle data before merging" },
  need_srt_content: { zh: "❌ 请先为音频块添加SRT字幕内容", en: "❌ Please add SRT subtitle content for chunks first" },
  merging_srt_subtitles: { zh: "正在合并SRT字幕...", en: "Merging SRT subtitles..." },
  merge_progress: { zh: "合并进度: {progress}%", en: "Merge progress: {progress}%" },
  // Audio Chunk Item
  audio_chunk_n: { zh: "音频块 {n}", en: "Audio Chunk {n}" },
  audio_chunk_number: { zh: "音频块 {number}", en: "Audio Chunk {number}" },
  chunk_duration_seconds: { zh: "{duration} 秒", en: "{duration} seconds" },
  coverage_rate: { zh: "覆盖率: {rate}%", en: "Coverage: {rate}%" },
  download_audio: { zh: "下载音频", en: "Download Audio" },
  download_audio_chunk: { zh: "下载音频块", en: "Download Audio Chunk" },
  interactive_transcription_analysis: { zh: "交互式转录质量分析与时间轴", en: "Interactive Transcription Quality Analysis & Timeline" },
  interactive_analysis_timeline: { zh: "交互式分析时间轴", en: "Interactive Analysis Timeline" },
  show_timeline: { zh: "显示时间轴", en: "Show Timeline" },
  hide_timeline: { zh: "隐藏时间轴", en: "Hide Timeline" },
  timeline_collapsed: { zh: "时间轴已折叠", en: "Timeline Collapsed" },
  click_show_timeline_hint: { zh: "点击上方按钮显示交互式时间轴", en: "Click the button above to show interactive timeline" },
  waiting_for_srt: { zh: "等待SRT内容", en: "Waiting for SRT Content" },
  waiting_srt_content: { zh: "等待SRT字幕内容", en: "Waiting for SRT Content" },
  paste_srt_prompt: { zh: "粘贴SRT字幕后将显示完整宽度的交互式时间轴", en: "Interactive timeline will appear after pasting SRT subtitles" },
  paste_srt_timeline_hint: { zh: "粘贴SRT字幕内容后将显示交互式时间轴", en: "Interactive timeline will appear after pasting SRT content" },
  paste_ai_srt_content: { zh: "粘贴 AI 生成的 SRT 字幕内容", en: "Paste AI-generated SRT Subtitle Content" },
  paste_ai_generated_srt: { zh: "粘贴 AI 生成的 SRT 字幕内容", en: "Paste AI-generated SRT Subtitle Content" },
  supports_formats: { zh: "支持标准和AI格式", en: "Supports standard and AI formats" },
  supports_standard_ai_formats: { zh: "支持标准和AI格式", en: "Supports standard and AI formats" },
  srt_paste_placeholder: { zh: "在此粘贴AI生成的SRT字幕内容...\n\n支持格式:\n1. 标准格式: 00:00:00,195 --> 00:00:02,285\n2. AI格式: 00:00,195 --> 00:02,285", en: "Paste AI-generated SRT subtitle content here...\n\nSupported formats:\n1. Standard: 00:00:00,195 --> 00:00:02,285\n2. AI format: 00:00,195 --> 00:02,285" },
  srt_input_placeholder: { 
    zh: "请在此粘贴AI生成的SRT字幕内容...\n\n支持格式：\n1. 标准格式: 00:00:00,000 --> 00:00:02,300\n2. AI格式: 00:00,000 --> 00:02,300 (小时部分可选)\n\nAI格式说明：\n- 时间码可以省略小时部分\n- 毫秒使用逗号(,)分隔\n- 箭头(->)前后各有一个空格", 
    en: "Paste AI-generated SRT subtitle content here...\n\nSupported formats:\n1. Standard: 00:00:00,000 --> 00:00:02,300\n2. AI format: 00:00,000 --> 00:02,300 (hours optional)\n\nAI format notes:\n- Hours can be omitted\n- Milliseconds are separated by comma(,)\n- One space before/after the arrow (-->)" 
  },
  file_path: { zh: "文件路径:", en: "File Path:" },
  file_path_label: { zh: "文件路径", en: "File Path" },
  quick_stats: { zh: "快速统计", en: "Quick Stats" },
  quick_statistics: { zh: "快速统计", en: "Quick Statistics" },
  coverage: { zh: "覆盖率", en: "Coverage" },
  coverage_percentage: { zh: "覆盖率 {coverage}%", en: "Coverage {coverage}%" },
  subtitle_segments: { zh: "字幕段数", en: "Subtitle Segments" },
  subtitle_segment_count: { zh: "字幕段数", en: "Subtitle Segment Count" },
  large_gaps: { zh: "大间隙", en: "Large Gaps" },
  large_gaps_count: { zh: "大间隙数量", en: "Large Gaps Count" },
  total_duration: { zh: "总时长", en: "Total Duration" },
  total_duration_label: { zh: "总时长", en: "Total Duration" },
  no_chunks_message: { zh: "请先进行音频分割以显示音频块", en: "Please split audio first to display chunks" },
  no_chunks_instruction: { zh: "在\"音频分割\"标签页上传音频文件并处理", en: "Upload and process audio files in the 'Split' tab" },
  // SRT Merge Tab
  srt_subtitle_merge: { zh: "SRT字幕合并", en: "SRT Subtitle Merge" },
  merge_description: { zh: "将各个音频块的SRT字幕文件合并为完整的字幕文件", en: "Merge SRT subtitle files from individual audio chunks into a complete subtitle file" },
  chunk_directory_path: { zh: "音频块目录路径", en: "Audio Chunk Directory Path" },
  directory_placeholder: { zh: "例如：temp_audio_chunks_1234567890", en: "e.g.: temp_audio_chunks_1234567890" },
  directory_instruction: { zh: "输入包含音频块和SRT文件的目录路径", en: "Enter the directory path containing audio chunks and SRT files" },
  merge_srt_files: { zh: "合并SRT文件", en: "Merge SRT Files" },
  merge_progress_label: { zh: "合并进度: {progress}%", en: "Merge progress: {progress}%" },
  // Configuration Tab
  processing_config: { zh: "处理配置", en: "Processing Configuration" },
  config_description: { zh: "调整音频处理参数和VAD设置", en: "Adjust audio processing parameters and VAD settings" },
  target_sample_rate: { zh: "目标采样率 (Hz)", en: "Target Sample Rate (Hz)" },
  target_channels: { zh: "目标声道数", en: "Target Channels" },
  audio_format: { zh: "音频格式", en: "Audio Format" },
  audio_bitrate: { zh: "音频比特率", en: "Audio Bitrate" },
  max_chunk_duration: { zh: "最大块时长 (秒)", en: "Max Chunk Duration (s)" },
  min_silence_duration: { zh: "最小静音时长 (毫秒)", en: "Min Silence Duration (ms)" },
  max_workers: { zh: "最大工作线程数", en: "Max Workers" },
  enable_parallel_processing: { zh: "启用并行处理", en: "Enable Parallel Processing" },
  // Result Cards
  split_result: { zh: "分割结果", en: "Split Result" },
  merge_result: { zh: "合并结果", en: "Merge Result" },
  success: { zh: "成功", en: "Success" },
  error: { zh: "错误", en: "Error" },
  generated_chunks: { zh: "生成的音频块 ({count})", en: "Generated Audio Chunks ({count})" },
  chunk_duration: { zh: "音频块 {idx}: {duration}秒", en: "Chunk {idx}: {duration}s" },
  merged_srt_file: { zh: "合并后的SRT文件", en: "Merged SRT File" },
  download_merged_srt: { zh: "下载合并后的SRT", en: "Download Merged SRT" },
  total_chunks_stat: { zh: "总块数", en: "Total Chunks" },
  processed_chunks_stat: { zh: "已处理", en: "Processed" },
  missing_chunks_stat: { zh: "缺失", en: "Missing" },
  subtitles_count: { zh: "字幕数", en: "Subtitles" },
  // Timeline Visualization
  invalid_duration_data: { zh: "无效的音频时长数据", en: "Invalid audio duration data" },
  interactive_transcription_timeline: { zh: "交互式转录时间轴", en: "Interactive Transcription Timeline" },
  segments_count: { zh: "{count} 个字幕段", en: "{count} subtitle segments" },
  audio_loaded: { zh: "🔊 音频已加载", en: "🔊 Audio loaded" },
  audio_loading: { zh: "🔄 加载中", en: "🔄 Loading" },
  no_audio_file_available: { zh: "🔇 无音频文件", en: "🔇 No audio file" },
  volume: { zh: "音量", en: "Volume" },
  current_subtitle_segment: { zh: "当前字幕段 ({start} - {end})", en: "Current Subtitle Segment ({start} - {end})" },
  segment_duration: { zh: "时长: {duration}", en: "Duration: {duration}" },
  current_subtitle_segment_title: { zh: "当前字幕段", en: "Current Subtitle Segment" },
  audio_playback_instruction: { zh: "播放音频时将显示对应的字幕内容", en: "Subtitle content will display during audio playback" },
  load_audio_first: { zh: "请先加载音频文件", en: "Please load audio file first" },
  timeline_display_mode: { zh: "时间轴显示模式:", en: "Timeline Display Mode:" },
  adaptive_mode: { zh: "智能适应 (推荐)", en: "Adaptive (Recommended)" },
  proportional_mode: { zh: "按比例显示", en: "Proportional Display" },
  min_segment_width: { zh: "最小段宽:", en: "Min Segment Width:" },
  current_time: { zh: "进度: {percent}%", en: "Progress: {percent}%" },
  // Timeline Legend
  transcribed_area: { zh: "已转录区域", en: "Transcribed Area" },
  current_playback_position: { zh: "当前播放位置", en: "Current Playback Position" },
  large_gap_threshold: { zh: "大间隙 (>{threshold}s)", en: "Large Gap (>{threshold}s)" },
  untranscribed_area: { zh: "未转录区域", en: "Untranscribed Area" },
  no_problem_areas: { zh: "✅ 无问题区域", en: "✅ No problem areas" },
  problem_areas_count: { zh: "⚠️ {count}个问题区域", en: "⚠️ {count} problem areas" },
  // Default template content
  default_template_content: { 
    zh: `# 核心任务
将提供的日语音频内容转录成日语，并生成格式完全正确、时间精确的 SRT 字幕文件。

# 背景信息
。。。

# 特殊名词
。。。

# 重要要求
1. **语言**  
   - 保留原有语气词，但不要加入多余解释或注释。

2. **字幕切分**
   - 每条字幕建议不超过 25 个日语字符（不含标点），且必须在同一行内完成，禁止换行。
   - 一条字幕必须是语义完整的短语或句子。
   - 长句需要智能切分为多条字幕，禁止在一条字幕中进行换行。
   
3. **标点处理**
   - 每条字幕**开头和末尾**不要有标点（如「。」「、」）。
   - 字幕中间的必要标点可保留。

4. **时间码规范**
   - 时间码必须严格遵循 'MM:SS,ms --> MM:SS,ms' 格式（不要写小时部分）。
   - 处理的只是一个音频片段，时间应从 '00:00,000' 开始递增。
   - 每条字幕的结束时间必须大于开始时间。

5. **输出格式**
   - 只输出标准 SRT 文件内容，不要包含任何额外解释、提示或 Markdown 代码块标记。
   - 每条字幕块结构为：
       1) 序号（从 1 开始递增）
       2) 时间行（严格遵循 'MM:SS,ms --> MM:SS,ms' 格式）
       3) 字幕文本
       4) 空行

# 输出示例（示例文本为虚构）
1
00:01,200 --> 00:03,800
おはようございます

2
00:04,000 --> 00:06,500
今日は天気がいいですね

# 错误示例
1
00:01,200 --> 00:06,500
おはようございます
今日は天気がいいですね
（换行了）`,
    en: `# Core Task
Transcribe the provided Japanese audio content into Japanese and generate a correctly formatted, time-accurate SRT subtitle file.

# Background Information
...

# Special Terms
...

# Important Requirements
1. **Language**
   - Preserve original tone words, but do not add unnecessary explanations or annotations.

2. **Subtitle Segmentation**
   - Each subtitle should not exceed 25 Japanese characters (excluding punctuation) and must be completed on the same line, no line breaks allowed.
   - Each subtitle must be a semantically complete phrase or sentence.
   - Long sentences need to be intelligently split into multiple subtitles, no line breaks within a single subtitle.
   
3. **Punctuation Handling**
   - Do not have punctuation at the **beginning and end** of each subtitle (such as 「。」「、」).
   - Necessary punctuation in the middle of subtitles can be retained.

4. **Timecode Specifications**
   - Timecodes must strictly follow the 'MM:SS,ms --> MM:SS,ms' format (do not include hour part).
   - Processing only an audio segment, time should start incrementing from '00:00,000'.
   - The end time of each subtitle must be greater than the start time.

5. **Output Format**
   - Output only standard SRT file content, do not include any additional explanations, prompts, or Markdown code block markers.
   - Each subtitle block structure:
       1) Serial number (starting from 1 and incrementing)
       2) Time line (strictly following 'MM:SS,ms --> MM:SS,ms' format)
       3) Subtitle text
       4) Empty line

# Output Example (example text is fictional)
1
00:01,200 --> 00:03,800
おはようございます

2
00:04,000 --> 00:06,500
今日は天気がいいですね

# Error Example
1
00:01,200 --> 00:06,500
おはようございます
今日は天気がいいですね
(Line break)`
  },
  // Additional missing translations
  default_threshold_seconds: { zh: "默认30秒阈值", en: "Default 30s threshold" },
  unknown_error_occurred: { zh: "发生未知错误", en: "Unknown error occurred" },
  ignore_unparseable_fragments: { zh: "忽略无法解析的片段", en: "Ignore unparseable fragments" },
  http_error_status_code: { zh: "HTTP错误! 状态: {status}", en: "HTTP error! Status: {status}" },
  no_response_content_error: { zh: "无响应内容", en: "No response content" },
  sse_events_separated: { zh: "SSE 事件以空行分隔", en: "SSE events separated by empty lines" },
  // Additional missing translations for MergeSRT interface
  merge_srt_button_new: { zh: "合并SRT文件", en: "Merge SRT Files" },
  merging_in_progress: { zh: "合并中...", en: "Merging..." },
  merge_progress_percent_new: { zh: "合并进度: {progress}%", en: "Merge progress: {progress}%" },
  // Settings interface translations
  processing_configuration: { zh: "处理配置", en: "Processing Configuration" },
  config_description_text: { zh: "调整音频处理参数和VAD设置", en: "Adjust audio processing parameters and VAD settings" },
  target_sample_rate_hz_new: { zh: "目标采样率 (Hz)", en: "Target Sample Rate (Hz)" },
  target_channels_count: { zh: "目标声道数", en: "Target Channels" },
  audio_format_label_new: { zh: "音频格式", en: "Audio Format" },
  audio_bitrate_label_new: { zh: "音频比特率", en: "Audio Bitrate" },
  max_chunk_duration_seconds_new: { zh: "最大块时长 (秒)", en: "Max Chunk Duration (s)" },
  min_silence_duration_ms_new: { zh: "最小静音时长 (毫秒)", en: "Min Silence Duration (ms)" },
  max_workers_count: { zh: "最大工作线程数", en: "Max Workers" },
  enable_parallel_processing_new: { zh: "启用并行处理", en: "Enable Parallel Processing" },
  // Result cards translations
  split_result_title_new: { zh: "分割结果", en: "Split Result" },
  merge_result_title_new: { zh: "合并结果", en: "Merge Result" },
  success_badge_new: { zh: "成功", en: "Success" },
  error_badge_new: { zh: "错误", en: "Error" },
  generated_audio_chunks_new: { zh: "生成的音频块 ({count})", en: "Generated Audio Chunks ({count})" },
  audio_chunk_duration_new: { zh: "音频块 {idx}: {duration}秒", en: "Chunk {idx}: {duration}s" },
  merged_srt_file_label: { zh: "合并后的SRT文件", en: "Merged SRT File" },
  download_merged_srt_button_new: { zh: "下载合并后的SRT", en: "Download Merged SRT" },
  total_chunks_label_new: { zh: "总块数", en: "Total Chunks" },
  processed_label_new: { zh: "已处理", en: "Processed" },
  missing_label_new: { zh: "缺失", en: "Missing" },
  subtitles_count_label_new: { zh: "字幕数", en: "Subtitles" },
  // Statistics translations for manage interface
  analyzed_chunks_count: { zh: "已分析块数", en: "Analyzed Chunks" },
  merge_preparation_status_text_new: { zh: "{count}/{total} 个音频块有SRT数据", en: "{count}/{total} chunks have SRT data" },
  can_start_merge_new: { zh: "✅ 可以开始合并，大部分音频块已有字幕数据", en: "✅ Ready to merge, most chunks have subtitle data" },
  suggest_add_more_new: { zh: "⚠️ 建议继续添加更多字幕数据后再合并", en: "⚠️ Recommend adding more subtitle data before merging" },
  please_add_srt_first_new: { zh: "❌ 请先为音频块添加SRT字幕内容", en: "❌ Please add SRT subtitle content for chunks first" },
  merging_srt_progress: { zh: "正在合并SRT字幕...", en: "Merging SRT subtitles..." },
  // History interface usage tips translations
  usage_tips_title_new: { zh: "使用提示", en: "Usage Tips" },
  tip_1_new: { zh: "点击\"进入管理\"按钮可以直接打开音频块管理界面继续转录工作", en: "Click \"Manage\" button to open chunk management interface and continue transcription" },
  tip_2_new: { zh: "绿色进度条表示转录完成度，红色状态表示需要继续添加字幕", en: "Green progress bar indicates transcription completion, red status means subtitles need to be added" },
  tip_3_new: { zh: "可以随时切换项目，每个项目的转录进度都会自动保存", en: "You can switch between projects anytime, transcription progress is automatically saved" },
  tip_4_new: { zh: "建议在添加完大部分字幕后使用\"合并成完整字幕\"功能", en: "Recommend using \"Merge to Complete Subtitles\" after adding most subtitles" },
  // Batch operations translations
  batch_mode: { zh: "批量模式", en: "Batch Mode" },
  exit_batch_mode: { zh: "退出批量", en: "Exit Batch" },
  select_all: { zh: "全选", en: "Select All" },
  deselect_all: { zh: "取消全选", en: "Deselect All" },
  selected_projects: { zh: "已选择 {count}/{total} 个项目", en: "Selected {count}/{total} projects" },
  delete_selected: { zh: "删除选中项 ({count})", en: "Delete Selected ({count})" },
  no_projects_selected: { zh: "没有选择任何项目", en: "No projects selected" },
  // Audio player UI translations
  audio_loaded: { zh: "音频已加载", en: "Audio loaded" },
  audio_loading: { zh: "音频加载中...", en: "Loading audio..." },
  reload_audio: { zh: "重新加载音频", en: "Reload Audio" },
  current_playback_position: { zh: "当前播放位置", en: "Current Position" },
  transcribed_region: { zh: "已转录区域", en: "Transcribed" },
  untranscribed_region: { zh: "未转录区域", en: "Untranscribed" },
  large_gap: { zh: "大间隙 (> {threshold}秒)", en: "Large Gap (> {threshold}s)" },
  view_details: { zh: "查看详情", en: "View Details" },
  gap_interval: { zh: "区间 {number}: {start} - {end}", en: "Interval {number}: {start} - {end}" },
  issue_areas: { zh: "{count}个问题区域", en: "{count} issue areas" },
  no_issue_areas: { zh: "无问题区域", en: "No issue areas" },
  
  // Additional statistics panel translations
  total_large_gaps_count: { zh: "大间隙总数", en: "Total Large Gaps" },
  // Config save button and status translations
  save_config_button: { zh: "保存配置", en: "Save Config" },
  saving_config: { zh: "保存中...", en: "Saving..." },
  config_save_success: { zh: "配置保存成功！", en: "Configuration saved successfully!" },
  config_save_failed: { zh: "配置保存失败", en: "Configuration save failed" },
  config_save_error_prefix: { zh: "保存失败: ", en: "Save failed: " },
  config_save_exception: { zh: "保存异常，请检查网络连接", en: "Save error, please check network connection" },
  config_auto_load_tip: { zh: "💡 配置将保存到服务器，下次启动时自动加载", en: "💡 Configuration will be saved to server and auto-loaded on next startup" },
  // Error messages and alerts
  project_file_corrupted: { zh: "项目文件不存在或已损坏，无法加载", en: "Project file does not exist or is corrupted, cannot load" },
  load_project_failed: { zh: "加载项目失败", en: "Failed to load project" },
  network_error_prefix: { zh: "网络错误: ", en: "Network error: " },
  api_error_prefix: { zh: "API错误: ", en: "API error: " },
  project_loaded_message: { zh: "已加载历史项目: ", en: "Loaded history project: " },
  refresh_projects_status_complete: { zh: "项目状态刷新完成", en: "Project status refresh completed" },
  total_projects: { zh: "总项目: ", en: "Total projects: " },
  valid_projects: { zh: "有效项目: ", en: "Valid projects: " },
  invalid_projects: { zh: "无效项目: ", en: "Invalid projects: " },
  refresh_projects_failed: { zh: "刷新项目状态失败，请检查网络连接和后端服务", en: "Failed to refresh project status, please check network connection and backend service" },
  download_failed: { zh: "下载失败", en: "Download failed" },
  // Batch delete operation messages
  batch_delete_failed: { zh: "批量删除失败: ", en: "Batch delete failed: " },
  project_deleted_success: { zh: '项目"{name}"删除成功！\n\n删除了 {count} 个文件', en: 'Project "{name}" deleted successfully!\n\nDeleted {count} files' },
  delete_project_files_failed: { zh: '删除项目文件失败：\n{error}\n\n仅从历史记录中移除该项目。', en: 'Failed to delete project files:\n{error}\n\nOnly removed from history.' },
  project_removed_from_history: { zh: '项目"{name}"已从历史记录中移除。', en: 'Project "{name}" has been removed from history.' },
  // Confirm delete dialog messages
  confirm_delete_projects: { zh: '确定要删除选中的 {count} 个项目吗？', en: 'Are you sure you want to delete the selected {count} projects?' },
  will_permanently_delete_valid_projects: { zh: '⚠️ 将永久删除 {count} 个有效项目的所有文件', en: '⚠️ Will permanently delete all files of {count} valid projects' },
  will_remove_invalid_projects: { zh: '🗑️ 将从历史记录中移除 {count} 个无效项目', en: '🗑️ Will remove {count} invalid projects from history' },
  operation_cannot_be_undone: { zh: '此操作无法撤销！', en: 'This operation cannot be undone!' },
}

interface I18nCtx {
  lang: Lang
  setLang: (l: Lang) => void
  t: (key: keyof typeof dict, params?: Record<string, string | number>) => string
}

const I18nContext = createContext<I18nCtx | null>(null)

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLang] = useState<Lang>("zh")

  useEffect(() => {
    const saved = (typeof window !== "undefined" && localStorage.getItem("lang")) as Lang | null
    if (saved === "zh" || saved === "en") setLang(saved)
  }, [])

  useEffect(() => {
    if (typeof window !== "undefined") localStorage.setItem("lang", lang)
  }, [lang])

  const t = useMemo(() => {
    return (key: keyof typeof dict, params?: Record<string, string | number>) => {
      const item = dict[key]
      let s = (item?.[lang] ?? String(key)) as string
      if (params) {
        for (const [k, v] of Object.entries(params)) {
          s = s.replace(new RegExp(`\\{${k}\\}`, "g"), String(v))
        }
      }
      return s
    }
  }, [lang])

  const value: I18nCtx = { lang, setLang, t }
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export function useI18n() {
  const ctx = useContext(I18nContext)
  if (!ctx) throw new Error("useI18n must be used within I18nProvider")
  return ctx
}
