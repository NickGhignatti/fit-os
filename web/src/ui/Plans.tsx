import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { Recurrence } from '../domain/plan';
import type { PlanRepository } from '../domain/repositories';
import { t } from '../i18n';
import { Icons, ActionMenu, ConfirmDialog, PromptDialog } from './kit';

export interface PlanLike {
  readonly id: string;
  readonly name: string;
  readonly recurrence: Recurrence;
  readonly isActive: boolean;
}

interface DeleteText {
  readonly deleteMessage: 'plan.deleteTraining' | 'plan.deleteDiet';
}

export const TRAINING_TEXTS: DeleteText = { deleteMessage: 'plan.deleteTraining' };

export const DIET_TEXTS: DeleteText = { deleteMessage: 'plan.deleteDiet' };

/** The ⋮ menu of a plan: rename, make active, delete. */
export const PlanMenu = <P extends PlanLike>({ plan, repo, texts, afterDelete }: {
  plan: P; repo: PlanRepository<P>; texts: DeleteText; afterDelete?: () => void;
}) => {
  const [dialog, setDialog] = useState<'rename' | 'delete' | null>(null);
  return (
    <>
      <ActionMenu actions={[
        { label: t('plan.rename'), onSelect: () => setDialog('rename') },
        { label: t(plan.isActive ? 'plan.deactivate' : 'plan.activate'), onSelect: () => void repo.setPlanActive(plan.id, !plan.isActive) },
        { label: t('common.delete'), danger: true, onSelect: () => setDialog('delete') },
      ]} />
      {dialog === 'rename' && (
        <PromptDialog title={t('plan.rename')} label={t('plan.name')} initial={plan.name} onClose={() => setDialog(null)}
          onSubmit={(name) => void repo.save({ ...plan, name })} />
      )}
      {dialog === 'delete' && (
        <ConfirmDialog title={t('plan.deleteTitle', { name: plan.name })} message={t(texts.deleteMessage)} onClose={() => setDialog(null)}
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
            <button className="icon-btn small-icon" aria-label={t('plan.deleteNamed', { name: plan.name })} onClick={() => setDeleting(plan)}>{Icons.trash}</button>
            <input type="checkbox" className="switch" aria-label={t('plan.activeNamed', { name: plan.name })} checked={plan.isActive} onChange={(e) => void repo.setPlanActive(plan.id, e.target.checked)} />
          </div>
        ))}
      </div>
      {deleting && (
        <ConfirmDialog title={t('plan.deleteTitle', { name: deleting.name })} message={t(texts.deleteMessage)} onClose={() => setDeleting(null)}
          onConfirm={() => void repo.delete(deleting.id)} />
      )}
    </>
  );
};
