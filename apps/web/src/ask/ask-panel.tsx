import { useState } from 'react'
import { readCitedNumbers } from 'repotron-domain'

import { CitationPanel } from '../citations/citation-panel'
import { SourcesLayout } from '../citations/sources-layout'
import { useCitationFocus } from '../citations/use-citation-focus'
import { TurnstileWidget } from '../turnstile/turnstile-widget'
import { AnswerCard } from './answer-card'
import { ANSWER_PHASE, type AnswerStreamState } from './answer-stream-state'
import { ASK_TEXT } from './ask.constants'
import {
  explainFeatureRequest,
  questionRequest,
  startHereRequest,
  withTurnstile,
  type AskRequest,
  type PendingAsk,
} from './ask-request'
import { FeatureNameDialog } from './feature-name-dialog'
import { PresetButtons } from './preset-buttons'
import { QuestionForm } from './question-form'
import { QuestionSuggestions } from './question-suggestions'

type AskPanelProps = {
  answer: AnswerStreamState
  onAsk(request: AskRequest): void
}

/** The question form, the answer, and the sources of one index. */
export function AskPanel({ answer, onAsk }: AskPanelProps) {
  const [isFeatureDialogOpen, setIsFeatureDialogOpen] = useState(false)
  const [lastRequest, setLastRequest] = useState<PendingAsk | null>(null)
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null)
  const [turnstileResetKey, setTurnstileResetKey] = useState(0)
  const { focusedNumber, focusCitation } = useCitationFocus()
  const isIdle = answer.phase === ANSWER_PHASE.IDLE
  const canAsk = turnstileToken !== null
  const citedNumbers = readCitedNumbers(answer.text, answer.citations.length)

  /** Keeps the request, so a failed answer can ask it again. A token works once. */
  function ask(pending: PendingAsk) {
    if (turnstileToken === null) return
    setLastRequest(pending)
    onAsk(withTurnstile(pending, turnstileToken))
    setTurnstileResetKey((key) => key + 1)
  }

  function explainFeature(featureName: string) {
    setIsFeatureDialogOpen(false)
    ask(explainFeatureRequest(featureName))
  }

  function askAgain() {
    if (lastRequest !== null) ask(lastRequest)
  }

  return (
    <SourcesLayout
      sources={
        <CitationPanel
          citations={answer.citations}
          citedNumbers={citedNumbers}
          focusedNumber={focusedNumber}
          isLoading={answer.phase === ANSWER_PHASE.WAITING}
        />
      }
    >
      <div className="space-y-8">
        <QuestionForm
          canAsk={canAsk}
          onSubmit={(question) => ask(questionRequest(question))}
          presets={
            <PresetButtons
              canAsk={canAsk}
              onStartHere={() => ask(startHereRequest())}
              onExplainFeature={() => setIsFeatureDialogOpen(true)}
            />
          }
        />
        <TurnstileWidget className="px-1" onToken={setTurnstileToken} resetKey={turnstileResetKey} />
        {isIdle ? (
          <QuestionSuggestions canAsk={canAsk} onSelect={(question) => ask(questionRequest(question))} />
        ) : (
          <AnswerCard answer={answer} canRetry={canAsk} onSelectCitation={focusCitation} onRetry={askAgain} />
        )}
        <p className="px-1 text-[13px] text-mute">{ASK_TEXT.DISCLAIMER}</p>
      </div>
      {isFeatureDialogOpen ? (
        <FeatureNameDialog
          canAsk={canAsk}
          onClose={() => setIsFeatureDialogOpen(false)}
          onSubmit={explainFeature}
        />
      ) : null}
    </SourcesLayout>
  )
}
