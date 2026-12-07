import './LockedScreen.css';
import { useState } from 'react';
import type { QuestionResponse } from '../../shared/api';
import { rangeOf } from '../../shared/chartGeometry';
import {
  formatCalls,
  formatScope,
  formatSettles,
} from '../../shared/format';
import { leaningSide, payoutFor, sideLabel } from '../../shared/scoring';
import type { Call } from '../../shared/types';
import {
  BackNav,
  CrowdChart,
  LockConfirmation,
  PayoutTiles,
  PrimaryAction,
  ShareCallCard,
} from '../components';

export type LockedScreenProps = {
  detail: QuestionResponse;
  call: Call;
  position: { index: number; total: number };
  // Label for the bottom button, e.g. "Next: Seattle rain".
  nextLabel: string;
  onBack: () => void;
  onNext: () => void;
  // Whether this call was already shared, so the box starts as posted.
  shared?: boolean;
  // Resolves to whether the call is now shared (posted, or posted before).
  onShare: (message: string) => Promise<boolean>;
  // Your snoovatar, drawn at your call on the chart.
  avatarUrl?: string;
};

export const LockedScreen = ({
  detail,
  call,
  position,
  nextLabel,
  onBack,
  onNext,
  onShare,
  shared = false,
  avatarUrl,
}: LockedScreenProps) => {
  const { question, subreddit } = detail;
  // Starts empty: the player writes their own words (Reddit app review
  // allows top-level call comments only with the player's own message).
  const [message, setMessage] = useState('');
  const [shareStatus, setShareStatus] = useState<'idle' | 'sharing' | 'shared'>(
    shared ? 'shared' : 'idle'
  );
  const share = () => {
    setShareStatus('sharing');
    void onShare(message).then((shared) =>
      setShareStatus(shared ? 'shared' : 'idle')
    );
  };
  const range = rangeOf(subreddit.points);
  const leaning = leaningSide(detail.yesPct);
  const yesLabel = sideLabel(question.kind, 'yes');
  // The yes % at the moment of the call follows from its price.
  const yesPctAtCall = call.side === 'yes' ? call.price : 100 - call.price;

  return (
    <main data-screen="locked">
      <BackNav
        label="Today"
        onBack={onBack}
        trailing={`Question ${position.index + 1} of ${position.total}`}
      />
      <LockConfirmation
        question={question}
        call={call}
        settlesLabel={`settles ${formatSettles(question.settlesAt)}`}
      />
      <PayoutTiles
        kind={question.kind}
        side={call.side}
        payout={payoutFor(call.price)}
      />
      {range ? (
        <section data-part="crowd" data-side={leaning ?? undefined}>
          <header data-part="crowd-header">
            <span>
              {formatScope(subreddit.scope)} - % calling {yesLabel}
            </span>
            <span>{formatCalls(subreddit.callCount)}</span>
          </header>
          <CrowdChart
            ariaLabel={`Crowd at ${detail.yesPct} percent ${yesLabel}; your ${sideLabel(question.kind, call.side)} call is marked`}
            range={range}
            series={[
              {
                id: 'sub',
                label: formatScope(subreddit.scope),
                points: subreddit.points,
                emphasis: 'primary',
              },
            ]}
            you={{
              marker: { at: call.at, side: call.side, yesPct: yesPctAtCall },
              label: `You - ${sideLabel(question.kind, call.side)} at ${call.price}`,
              ...(avatarUrl ? { avatarUrl } : {}),
            }}
            pctTicks={[0, 50]}
          />
        </section>
      ) : null}
      <ShareCallCard
        message={message}
        onMessageChange={setMessage}
        onShare={share}
        status={shareStatus}
      />
      <PrimaryAction label={nextLabel} onClick={onNext} />
    </main>
  );
};
