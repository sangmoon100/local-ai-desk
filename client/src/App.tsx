import { useState } from "react";
import { ChatArea } from "./components/ChatArea";
import { ChatSettingsDrawer, DEFAULT_CHAT_OPTIONS } from "./components/ChatSettingsDrawer";
import { BenchmarkArea } from "./components/BenchmarkArea";
import { Sidebar } from "./components/Sidebar";
import type { WorkspaceMode } from "./components/WorkspaceTabs";
import { useBenchmark } from "./hooks/useBenchmark";
import { useChatSessions } from "./hooks/useChatSessions";
import { useChatStream } from "./hooks/useChatStream";
import { useModelCatalog } from "./hooks/useModelCatalog";
import type { ChatOptions } from "./types/chat";

/** 세션·모델·스트리밍 hook을 조합하는 최상위 화면이다. */
export default function App() {
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [chatOptions, setChatOptions] = useState<ChatOptions>(DEFAULT_CHAT_OPTIONS);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>("chat");

  const sessions = useChatSessions({ onError: setError });
  const models = useModelCatalog({ onError: setError });
  const benchmark = useBenchmark({
    chatOptions,
    onError: setError,
    onModelsChanged: models.refreshModels,
  });
  const chat = useChatStream({
    activeSession: sessions.activeSession,
    activeProvider: models.activeProvider,
    activeModelKey: models.activeModelKey,
    chatOptions,
    onSessionUpdate: sessions.replaceSession,
    onSessionActivate: sessions.selectSession,
    onError: setError,
  });

  async function handleNewChat() {
    const session = await sessions.createNewChat();
    if (session) {
      setDraft("");
      setSidebarOpen(false);
    }
  }

  async function handleSubmit() {
    if (
      !draft.trim() ||
      chat.isStreaming ||
      sessions.isLoading ||
      models.isSwitching ||
      sessions.deletingSessionId !== null
    ) {
      return;
    }

    const prompt = draft;
    setDraft("");
    await chat.send(prompt);
  }

  return (
    <div className="app-shell flex overflow-hidden bg-stone-50 text-stone-900">
      <Sidebar
        sessions={sessions.sessions}
        activeSessionId={sessions.activeSessionId}
        isOpen={sidebarOpen}
        isBusy={chat.isStreaming || benchmark.isRunning}
        deletingSessionId={sessions.deletingSessionId}
        onClose={() => setSidebarOpen(false)}
        onNewChat={() => void handleNewChat()}
        onSelect={(id) => {
          sessions.selectSession(id);
          setSidebarOpen(false);
        }}
        onDelete={(session) =>
          void sessions.deleteSession(session, chat.isStreaming || benchmark.isRunning)
        }
      />
      {workspaceMode === "chat" ? (
        <ChatArea
          session={sessions.activeSession}
          draft={draft}
          isStreaming={chat.isStreaming}
          isLoading={sessions.isLoading}
          isSwitching={models.isSwitching}
          isDeleting={sessions.deletingSessionId !== null}
          thinkingStartedAt={chat.thinkingStartedAt}
          models={models.models}
          activeModelKey={models.activeModelKey}
          activeProvider={models.activeProvider}
          enableThinking={chatOptions.enableThinking}
          onModelSelect={(provider, key) =>
            void models.selectModel(provider, key, chat.isStreaming || benchmark.isRunning)
          }
          onThinkingChange={(enableThinking) =>
            setChatOptions((current) => ({ ...current, enableThinking }))
          }
          onOpenSettings={() => setSettingsOpen(true)}
          error={error}
          sidebarOpen={sidebarOpen}
          onDraftChange={setDraft}
          onSubmit={() => void handleSubmit()}
          onStop={chat.stop}
          onOpenSidebar={() => setSidebarOpen(true)}
          onSuggestion={(suggestion) => setDraft(suggestion)}
          onModeChange={setWorkspaceMode}
        />
      ) : (
        <BenchmarkArea
          models={models.models}
          systemPrompt={benchmark.systemPrompt}
          temperature={benchmark.temperature}
          maxTokens={benchmark.maxTokens}
          prompt={benchmark.prompt}
          selectedKeys={benchmark.selectedKeys}
          results={benchmark.results}
          isRunning={benchmark.isRunning}
          execution={benchmark.execution}
          history={benchmark.history}
          sidebarOpen={sidebarOpen}
          error={error}
          onSystemPromptChange={benchmark.setSystemPrompt}
          onTemperatureChange={benchmark.setTemperature}
          onMaxTokensChange={benchmark.setMaxTokens}
          onPromptChange={benchmark.setPrompt}
          onToggleModel={benchmark.toggleModel}
          onRun={() => void benchmark.run(models.models)}
          onStop={benchmark.stop}
          onModeChange={setWorkspaceMode}
          onOpenSidebar={() => setSidebarOpen(true)}
          onLoadHistory={benchmark.loadHistory}
          onDeleteHistory={benchmark.deleteHistory}
        />
      )}
      <ChatSettingsDrawer
        open={settingsOpen}
        options={chatOptions}
        disabled={chat.isStreaming || benchmark.isRunning}
        onChange={setChatOptions}
        onClose={() => setSettingsOpen(false)}
      />
    </div>
  );
}
