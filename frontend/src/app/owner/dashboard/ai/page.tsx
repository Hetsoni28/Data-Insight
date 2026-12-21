"use client"

import { useState } from "react"
import { Conversation } from "@/components/owner/chat/Conversation"
import { SavedChats } from "@/components/owner/chat/SavedChats"
import { OwnerPage, PrimaryButton } from "@/components/owner/ui"

export default function AssistantPage() {
  // A new number starts an empty chat, also if one is open already
  const [chat, setChat] = useState<{ key: string | number; id?: string }>({ key: 0 })
  return (
    <OwnerPage title="AI Copilot" description="Questions about the whole platform." actions={<PrimaryButton onClick={() => setChat({ key: Date.now() })}>New chat</PrimaryButton>}>
      <div className="grid gap-6 lg:grid-cols-[16rem_minmax(0,1fr)]">
        <SavedChats open={chat.id} onOpen={(id) => setChat({ key: id, id })} />
        <Conversation key={chat.key} savedId={chat.id} />
      </div>
    </OwnerPage>
  )
}
