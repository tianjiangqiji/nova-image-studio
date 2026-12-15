"use client"

import { Switch as SwitchPrimitive } from "@base-ui/react/switch"

import { cn } from "@/lib/utils"

interface SwitchProps extends SwitchPrimitive.Root.Props {
  size?: "default" | "sm"
  variant?: "default" | "neutral"
}

function Switch({ className, size = "default", variant = "default", ...props }: SwitchProps) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        "peer inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border border-transparent p-0.5 shadow-sm transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 data-[checked]:bg-primary data-[unchecked]:bg-input",
        size === "sm" && "h-4 w-7 p-px",
        // 主题只用 data-theme 切换，没有 .dark 类；这里全部用主题 token，避免深色下 checked 轨道和背景融在一起。
        variant === "neutral" && "data-[checked]:bg-foreground data-[unchecked]:bg-muted-foreground/35",
        className
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb className={cn(
        "pointer-events-none block size-4 rounded-full shadow-lg ring-0 transition-transform data-[checked]:translate-x-4 data-[unchecked]:translate-x-0 data-[checked]:bg-primary-foreground data-[unchecked]:bg-foreground",
        size === "sm" && "size-3 data-[checked]:translate-x-3",
        variant === "neutral" && "data-[checked]:bg-background data-[unchecked]:bg-background",
      )} />
    </SwitchPrimitive.Root>
  )
}

export { Switch }
