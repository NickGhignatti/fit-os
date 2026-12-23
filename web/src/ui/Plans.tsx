import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { Recurrence } from '../domain/plan';
import type { PlanRepository } from '../domain/repositories';
import { Icons, ActionMenu, ConfirmDialog, PromptDialog } from './kit';

export interface PlanLike {
  readonly id: string;
  readonly name: string;
  readonly recurrence: Recurrence;
  readonly isActive: boolean;
}

interface DeleteText {
  readonly deleteMessage: string;
}

export const TRAINING_TEXTS: DeleteText = { deleteMessage: 'Its exercises will be removed. Workouts you already logged from it are kept.' };

export const DIET_TEXTS: DeleteText = { deleteMessage: 'Its meals and foods will be removed.' };

/** The ⋮ menu of a plan: rename, make active, delete. */
export const PlanMenu = <P extends PlanLike>({ plan, repo, texts, afterDelete }: {
  plan: P; repo: PlanRepository<P>; texts: DeleteText; afterDelete?: () => void;
}) => {
  const [dialog, setDialog] = useState<'rename' | 'delete' | null>(null);
  return (
    <>
      <ActionMenu actions={[
        { label: 'Rename', onSelect: () => setDialog('rename') },
        { label: plan.isActive ? 'Deactivate' : 'Set as active', onSelect: () => void repo.setPlanActive(plan.id, !plan.isActive) },
        { label: 'Delete', danger: true, onSelect: () => setDialog('delete') },
      ]} />
      {dialog === 'rename' && (
        <PromptDialog title="Rename" label="Name" initial={plan.name} onClose={() => setDialog(null)}
          onSubmit={(name) => void repo.save({ ...plan, name })} />
      )}
      {dialog === 'delete' && (
        <ConfirmDialog title={`Delete “${plan.name}”?`} message={texts.deleteMessage} onClose={() => setDialog(null)}
          onConfirm={() => void repo.delete(plan.id).then(afterDelete)} />
      )}
    </>
  );
};

/** Every saved plan in a box: a switch to follow it or not, a bin to delete it, and a tap to open it. */
export const PlanRows = <P extends PlanLike>({ plans, repo, texts, summary, href, onOpen }: {
  plans: readonly P[]; repo: PlanRepository<P>; texts: DeleteText; summary: (plan: P) => string; href: (plan: P) => string; onOpen?: () => void;
}) => {
  const [deleting, setDeleting] = useState<P | null>(null);
  return (
    <>
      <div className="stack">
        {plans.map((plan) => (
          <div key={plan.id} className="plan-box">
            <Link to={href(plan)} className="grow" onClick={onOpen}>
              <span className="title">{plan.name}</span><br />
              <span className="small muted">{summary(plan)}</span>
            </Link>
            <button className="icon-btn small-icon" aria-label={`Delete ${plan.name}`} onClick={() => setDeleting(plan)}>{Icons.trash}</button>
            <input type="checkbox" className="switch" aria-label={`${plan.name} active`} checked={plan.isActive} onChange={(e) => void repo.setPlanActive(plan.id, e.target.checked)} />
          </div>
        ))}
      </div>
      {deleting && (
        <ConfirmDialog title={`Delete “${deleting.name}”?`} message={texts.deleteMessage} onClose={() => setDeleting(null)}
          onConfirm={() => void repo.delete(deleting.id)} />
      )}
    </>
  );
};
