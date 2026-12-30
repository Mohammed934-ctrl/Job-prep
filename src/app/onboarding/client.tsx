"use client"

import { hasCurrentProfile } from "@/features/user/action"
import { Loader2Icon } from "lucide-react"
import { useRouter } from "next/navigation"
import { useEffect } from "react"

export function OnboardingClientpage() {
  const router = useRouter()

  useEffect(() => {
    const intervalId = setInterval(async () => {
      const ready = await hasCurrentProfile()
      if (!ready) return

      router.replace("/app")
      clearInterval(intervalId)
    }, 250)

    return () => {
      clearInterval(intervalId)
    }
  }, [router])

  return <Loader2Icon className="animate-spin size-24" />
}
