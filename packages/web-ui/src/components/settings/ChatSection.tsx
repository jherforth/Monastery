import { Coins, Zap, Timer, Brain, Feather } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { SwitchRow } from './SwitchRow';

export function ChatSection() {
  const show = useAppStore(s => s.chatDisplay);
  const setShow = useAppStore(s => s.setChatDisplay);
  const leanContext = useAppStore(s => s.leanContext);
  const setLeanContext = useAppStore(s => s.setLeanContext);

  return (
    <div className="space-y-7">
      <section>
        <h3 className="text-xs font-medium text-monastery-text-secondary uppercase tracking-wider mb-1">Under each reply</h3>
        <p className="text-xs text-monastery-text-muted mb-3">
          Shown below the model's replies. Hover the line for the full breakdown.
        </p>
        <div className="space-y-2">
          <SwitchRow icon={<Coins size={16} />} label="Token count"
            description="Prompt + completion tokens for the turn, when the endpoint reports them."
            checked={show.tokens} onChange={tokens => setShow({ tokens })} />
          <SwitchRow icon={<Zap size={16} />} label="Generation speed (tok/s)"
            description="Measured from the first token to the last. Marked ≈ when estimated from the stream."
            checked={show.speed} onChange={speed => setShow({ speed })} />
          <SwitchRow icon={<Timer size={16} />} label="Time to first token"
            description="How long the model took to start answering — mostly prompt processing."
            checked={show.firstToken} onChange={firstToken => setShow({ firstToken })} />
        </div>
      </section>

      <section>
        <h3 className="text-xs font-medium text-monastery-text-secondary uppercase tracking-wider mb-3">In each reply</h3>
        <SwitchRow icon={<Brain size={16} />} label="Show the model's thinking"
          description="The collapsible reasoning block for models that think out loud."
          checked={show.reasoning} onChange={reasoning => setShow({ reasoning })} />
      </section>

      <section>
        <h3 className="text-xs font-medium text-monastery-text-secondary uppercase tracking-wider mb-3">Context</h3>
        <SwitchRow icon={<Feather size={16} />} label="Lean context"
          description="Don't send harness notes (wrote / edit failed / errors) to the model — saves context on small local models. Same switch as the composer's Context menu."
          checked={leanContext} onChange={setLeanContext} />
      </section>
    </div>
  );
}
