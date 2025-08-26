"use client"

import React from "react"
import { useI18n, Lang } from "@/hooks/use-i18n"
import { Button } from "@/components/ui/button"

export function LanguageToggle() {
  const { lang, setLang } = useI18n()
  const next: Lang = lang === "zh" ? "en" : "zh"
  return (
    <div className="fixed top-3 right-3 z-50 flex items-center gap-2">
      <span className="text-xs text-muted-foreground">{lang.toUpperCase()}</span>
      <Button size="sm" variant="outline" onClick={() => setLang(next)}>
        {next.toUpperCase()}
      </Button>
    </div>
  )
}
