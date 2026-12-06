'use client';
// Task list for one list (or "Today"). Rows are memoised so ticking one task
// re-renders only that row; edits are applied optimistically by the parent.
import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownUp, Calendar, Check, ChevronDown, Flag, Flame, ListChecks, Mic, Plus, Repeat, StickyNote, Trash2, X, FolderInput } from 'lucide-react';
import type { Category, Subtask, Todo } from '@/types/todo';
import { useLanguage } from '@/lib/i18n/useLanguage';
import DatePicker, { dueLabel, dayKey } from './DatePicker';

type Priority = NonNullable<Todo['priority']>;
const PRIORITIES: Priority[] = ['high', 'medium', 'low'];
const P_LABEL: Record<Priority, [string, string]> = { high: ['High', 'عالية'], medium: ['Medium', 'متوسطة'], low: ['Low', 'منخفضة'] };

export type TodoPatch = { text?: string; notes?: string; subtasks?: Subtask[]; categoryId?: string };
export interface TaskActions {
  onToggle: (t: Todo) => void;
  onDelete: (id: string) => void;
  onPriority: (id: string, p: Priority | undefined) => void;
  onDue: (id: string, date: string | undefined) => void;
  onUpdate?: (id: string, patch: TodoPatch) => void;
}

type Filter = 'all' | 'today' | 'upcoming' | 'overdue' | 'flagged';
type Sort = 'smart' | 'due' | 'priority' | 'newest' | 'az';
const FILTER_KEY = 'vt_tasks_filter';
const SORT_KEY = 'vt_tasks_sort';

const day = (t: Todo) => (t.dueDate ? t.dueDate.split('T')[0] : '');
const rank = (t: Todo) => (t.priority === 'high' ? 0 : t.priority === 'medium' ? 1 : t.priority === 'low' ? 2 : 3);
const newest = (a: Todo, b: Todo) => (b.created_at || b.id).localeCompare(a.created_at || a.id);

const TaskRow = memo(function TaskRow({ todo, open, onOpen, actions, today, ar, lists }: {
  todo: Todo; open: boolean; onOpen: (id: string | null) => void; actions: TaskActions; today: string; ar: boolean; lists: Category[];
}) {
  const L = (en: string, a: string) => (ar ? a : en);
  const late = !todo.completed && !!todo.dueDate && day(todo) < today;
  const habit = !!todo.isHabit;
  const count = todo.habitCompletedCount || 0;
  const freq = todo.habitFrequency || 1;
  const subs = todo.subtasks || [];
  const subsDone = subs.filter(s => s.completed).length;
  const [title, setTitle] = useState(todo.text);
  const [notes, setNotes] = useState(todo.notes || '');
  const [newSub, setNewSub] = useState('');
  const [picking, setPicking] = useState(false);
  const [moving, setMoving] = useState(false);
  useEffect(() => { setTitle(todo.text); }, [todo.text]);
  useEffect(() => { setNotes(todo.notes || ''); }, [todo.notes]);

  const update = (patch: TodoPatch) => actions.onUpdate?.(todo.id, patch);
  const saveTitle = () => { const v = title.trim(); if (v && v !== todo.text) update({ text: v }); else setTitle(todo.text); };
  const setSubs = (next: Subtask[]) => update({ subtasks: next });
  const addSub = () => { const v = newSub.trim(); if (!v) return; setSubs([...subs, { id: Date.now().toString(36), text: v, completed: false }]); setNewSub(''); };

  // Phone swipe: right = done, left = delete. Only horizontal drags count, so scrolling still works.
  const [dx, setDx] = useState(0);
  const swipe = useRef<{ x: number; y: number; on: boolean | null } | null>(null);
  const DONE_AT = 80, DEL_AT = 120;
  const onTouchStart = (e: React.TouchEvent) => { if (open) return; const t = e.touches[0]; swipe.current = { x: t.clientX, y: t.clientY, on: null }; };
  const onTouchMove = (e: React.TouchEvent) => {
    const s0 = swipe.current; if (!s0) return;
    const t = e.touches[0]; const mx = t.clientX - s0.x, my = t.clientY - s0.y;
    if (s0.on === null) { if (Math.abs(mx) < 10 && Math.abs(my) < 10) return; s0.on = Math.abs(mx) > Math.abs(my) * 1.4; }
    if (s0.on) setDx(Math.max(-160, Math.min(130, mx)));
  };
  const onTouchEnd = () => {
    const d = dx; swipe.current = null; setDx(0);
    if (d >= DONE_AT) actions.onToggle(todo);
    else if (d <= -DEL_AT) actions.onDelete(todo.id);
  };

  return (
    <li className={`tk-row ${todo.completed ? 'is-done' : ''} ${open ? 'is-open' : ''}`} data-late={late ? '1' : undefined} data-p={todo.priority}>
      {dx !== 0 && <div className="tk-swipe" data-dir={dx > 0 ? 'done' : 'del'} data-armed={dx >= DONE_AT || dx <= -DEL_AT ? '1' : undefined} aria-hidden="true">
        {dx > 0 ? <span><Check size={16} /> {todo.completed ? L('Undo', 'رجّعها') : L('Done', 'خلصت')}</span> : <span><Trash2 size={16} /> {L('Delete', 'احذف')}</span>}
      </div>}
      <div className="tk-main" style={dx ? { transform: `translateX(${dx}px)` } : undefined}
        onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd} onTouchCancel={() => { swipe.current = null; setDx(0); }}>
        {habit && !todo.completed && freq > 1 ? (
          <button className="tk-habit" onClick={() => actions.onToggle(todo)} aria-label={L(`Log habit, ${count} of ${freq} done`, `سجّل العادة، ${count} من ${freq}`)}>
            <svg viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15" />{count > 0 && <circle cx="18" cy="18" r="15" style={{ strokeDasharray: `${(count / freq) * 94.2} 94.2` }} />}</svg>
            <span>{count}</span>
          </button>
        ) : (
          <button className="tk-check" data-on={todo.completed ? '1' : undefined} onClick={() => actions.onToggle(todo)}
            aria-label={todo.completed ? L('Mark as not done', 'رجّعها مش منجزة') : L('Mark as done', 'خلّصتها')}>
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7" /></svg>
          </button>
        )}
        <button className="tk-body" onClick={() => onOpen(open ? null : todo.id)} aria-expanded={open}>
          <span className="tk-text" dir="auto">{todo.text}</span>
          <span className="tk-meta">
            {todo.priority && <span className="tk-prio" data-p={todo.priority}>{L(...P_LABEL[todo.priority])}</span>}
            {!habit && todo.dueDate && <span className={late ? 'tk-late' : day(todo) === today ? 'tk-today' : ''}><Calendar size={11} /> {late ? L('Overdue · ', 'متأخرة · ') : ''}{dueLabel(todo.dueDate, ar)}</span>}
            {subs.length > 0 && <span className={subsDone === subs.length ? 'tk-subs-done' : ''}><ListChecks size={11} /> {subsDone}/{subs.length}</span>}
            {!!todo.notes?.trim() && <span title={todo.notes}><StickyNote size={11} /></span>}
            {habit && <span><Repeat size={11} /> {todo.habitDays?.length ? todo.habitDays.join(', ') : L('Daily', 'يومي')}{freq > 1 ? ` · ${count}/${freq}` : ''}</span>}
            {habit && (todo.habitStreak || 0) > 0 && <span className="tk-streak"><Flame size={11} /> {todo.habitStreak}{L('d', ' يوم')}</span>}
            {!!todo.attachments?.length && <span>{todo.attachments.length} {L(todo.attachments.length > 1 ? 'attachments' : 'attachment', 'مرفق')}</span>}
          </span>
        </button>
        <ChevronDown size={16} className="tk-chev" aria-hidden="true" />
      </div>
      {open && (
        <div className="tk-detail">
          {actions.onUpdate && (
            <input className="tk-title" dir="auto" value={title} onChange={e => setTitle(e.target.value)} onBlur={saveTitle}
              onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setTitle(todo.text); }} aria-label={L('Task name', 'اسم المهمة')} />
          )}
          <div className="tk-field">
            <span>{L('Priority', 'الأولوية')}</span>
            <div className="tk-seg" role="radiogroup" aria-label={L('Priority', 'الأولوية')}>
              {PRIORITIES.map(p => (
                <button key={p} role="radio" aria-checked={todo.priority === p} data-p={p} className={todo.priority === p ? 'is-on' : ''}
                  onClick={() => actions.onPriority(todo.id, todo.priority === p ? undefined : p)}>{L(...P_LABEL[p])}</button>
              ))}
            </div>
          </div>
          {!habit && (
            <div className="tk-field">
              <span>{L('Due', 'الموعد')}</span>
              <div className="tk-pop">
                <button type="button" className={`tk-chip ${todo.dueDate ? 'is-set' : ''} ${late ? 'is-late' : ''}`} onClick={() => setPicking(v => !v)}>
                  <Calendar size={13} /> {todo.dueDate ? dueLabel(todo.dueDate, ar) : L('Add date', 'حط موعد')}
                </button>
                {picking && <DatePicker ar={ar} value={todo.dueDate} onChange={v => actions.onDue(todo.id, v)} onClose={() => setPicking(false)} />}
              </div>
              {todo.dueDate && <button className="tk-icon" onClick={() => actions.onDue(todo.id, undefined)} aria-label={L('Clear due date', 'شيل الموعد')}><X size={14} /></button>}
            </div>
          )}
          {actions.onUpdate && lists.length > 1 && (
            <div className="tk-field">
              <span>{L('List', 'القائمة')}</span>
              <div className="tk-pop">
                <button type="button" className="tk-chip is-set" onClick={() => setMoving(v => !v)}>
                  <FolderInput size={13} /> {lists.find(c => c.id === todo.categoryId)?.name || L('General', 'عام')}
                </button>
                {moving && (
                  <div className="tk-menu" onMouseLeave={() => setMoving(false)}>
                    {lists.map(c => (
                      <button key={c.id} type="button" onClick={() => { setMoving(false); if (c.id !== todo.categoryId) update({ categoryId: c.id }); }}>
                        <span>{c.name}</span>{c.id === todo.categoryId && <Check size={13} />}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
          {actions.onUpdate && !habit && (
            <div className="tk-subs">
              <div className="tk-subs-head">{L('Steps', 'خطوات')}{subs.length > 0 && <em>{subsDone}/{subs.length}</em>}</div>
              {subs.map(s => (
                <div key={s.id} className={`tk-sub ${s.completed ? 'is-done' : ''}`}>
                  <button type="button" className="tk-check tk-check-sm" data-on={s.completed ? '1' : undefined} aria-label={s.completed ? L('Not done', 'مش منجزة') : L('Done', 'منجزة')}
                    onClick={() => setSubs(subs.map(x => (x.id === s.id ? { ...x, completed: !x.completed } : x)))}>
                    <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7" /></svg>
                  </button>
                  <span dir="auto">{s.text}</span>
                  <button type="button" className="tk-icon" aria-label={L('Remove step', 'احذف الخطوة')} onClick={() => setSubs(subs.filter(x => x.id !== s.id))}><X size={13} /></button>
                </div>
              ))}
              <form className="tk-sub-add" onSubmit={e => { e.preventDefault(); addSub(); }}>
                <Plus size={14} aria-hidden="true" />
                <input dir="auto" value={newSub} onChange={e => setNewSub(e.target.value)} placeholder={L('Add a step', 'ضيف خطوة')} aria-label={L('Add a step', 'ضيف خطوة')} />
              </form>
            </div>
          )}
          {actions.onUpdate && (
            <textarea className="tk-notes" dir="auto" rows={2} value={notes} placeholder={L('Notes', 'ملاحظات')}
              onChange={e => setNotes(e.target.value)} onBlur={() => { if (notes !== (todo.notes || '')) update({ notes }); }} aria-label={L('Notes', 'ملاحظات')} />
          )}
          {!!todo.attachments?.length && (
            <div className="tk-atts">
              {todo.attachments.map((a, i) => (
                <div key={i} className="tk-att">
                  {a.type === 'image' && <img src={a.url} alt={a.name} loading="lazy" />}
                  {a.type === 'video' && <video src={a.url} controls preload="metadata" />}
                  {a.type === 'audio' && <><Mic size={16} /><audio src={a.url} controls preload="none" /></>}
                </div>
              ))}
            </div>
          )}
          <div className="tk-foot">
            <button className="tk-del" onClick={() => actions.onDelete(todo.id)}><Trash2 size={14} /> {L('Delete task', 'احذف المهمة')}</button>
          </div>
        </div>
      )}
    </li>
  );
});

export default function TaskList({ todos, actions, onQuickAdd, onOpenComposer, emptyText, lists = [] }: {
  todos: Todo[]; actions: TaskActions; onQuickAdd?: (text: string, opts?: { dueDate?: string; priority?: Priority }) => void;
  onOpenComposer?: () => void; emptyText?: string; lists?: Category[];
}) {
  const { locale } = useLanguage();
  const ar = locale === 'ar';
  const L = (en: string, a: string) => (ar ? a : en);
  const [open, setOpen] = useState<string | null>(null);
  const [showDone, setShowDone] = useState(false);
  const [draft, setDraft] = useState('');
  const [draftDue, setDraftDue] = useState<string | undefined>();
  const [draftPrio, setDraftPrio] = useState<Priority | undefined>();
  const [picking, setPicking] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<Sort>('smart');
  const [sortOpen, setSortOpen] = useState(false);
  const sortRef = useRef<HTMLDivElement>(null);
  const today = dayKey(new Date());

  useEffect(() => {
    try {
      const f = localStorage.getItem(FILTER_KEY) as Filter | null; if (f) setFilter(f);
      const s = localStorage.getItem(SORT_KEY) as Sort | null; if (s) setSort(s);
    } catch { /* private mode */ }
  }, []);
  useEffect(() => {
    if (!sortOpen) return;
    const close = (e: Event) => { if (!sortRef.current?.contains(e.target as Node)) setSortOpen(false); };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [sortOpen]);
  const chooseFilter = (f: Filter) => { setFilter(f); try { localStorage.setItem(FILTER_KEY, f); } catch { /* */ } };
  const chooseSort = (s: Sort) => { setSort(s); setSortOpen(false); try { localStorage.setItem(SORT_KEY, s); } catch { /* */ } };

  const matches = (t: Todo, f: Filter) => {
    const d = day(t);
    if (f === 'today') return !!d && d <= today;
    if (f === 'upcoming') return !!d && d > today;
    if (f === 'overdue') return !!d && d < today;
    if (f === 'flagged') return t.priority === 'high';
    return true;
  };
  const counts = useMemo(() => {
    const open = todos.filter(t => !t.completed);
    return { all: open.length, today: open.filter(t => matches(t, 'today')).length, upcoming: open.filter(t => matches(t, 'upcoming')).length, overdue: open.filter(t => matches(t, 'overdue')).length, flagged: open.filter(t => matches(t, 'flagged')).length };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [todos, today]);

  const { active, done } = useMemo(() => {
    const byDue = (a: Todo, b: Todo) => (day(a) || '9999').localeCompare(day(b) || '9999');
    const cmp: Record<Sort, (a: Todo, b: Todo) => number> = {
      smart: (a, b) => (day(a) && day(a) < today ? 0 : 1) - (day(b) && day(b) < today ? 0 : 1) || rank(a) - rank(b) || byDue(a, b) || newest(a, b),
      due: (a, b) => byDue(a, b) || rank(a) - rank(b),
      priority: (a, b) => rank(a) - rank(b) || byDue(a, b),
      newest,
      az: (a, b) => a.text.localeCompare(b.text, ar ? 'ar' : 'en'),
    };
    const shown = todos.filter(t => matches(t, filter));
    return { active: shown.filter(t => !t.completed).sort(cmp[sort]), done: shown.filter(t => t.completed).sort(newest) };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [todos, today, filter, sort, ar]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text || !onQuickAdd) return;
    onQuickAdd(text, { dueDate: draftDue, priority: draftPrio });
    setDraft(''); setDraftDue(undefined); setDraftPrio(undefined);
  };
  const cyclePrio = () => setDraftPrio(p => (p === undefined ? 'high' : p === 'high' ? 'medium' : p === 'medium' ? 'low' : undefined));

  const FILTERS: [Filter, string, string][] = [['all', 'All', 'الكل'], ['today', 'Today', 'اليوم'], ['upcoming', 'Upcoming', 'الجاية'], ['overdue', 'Overdue', 'متأخرة'], ['flagged', 'Important', 'مهمة']];
  const SORTS: [Sort, string, string][] = [['smart', 'Smart', 'ذكي'], ['due', 'Due date', 'الموعد'], ['priority', 'Priority', 'الأولوية'], ['newest', 'Newest', 'الأحدث'], ['az', 'A–Z', 'أبجدي']];

  return (
    <div className="tk">
      {onQuickAdd && (
        <form className="tk-add" onSubmit={submit}>
          <Plus size={18} aria-hidden="true" />
          <input className="tk-in" value={draft} onChange={e => setDraft(e.target.value)} placeholder={L('Add a task and press Enter', 'ضيف مهمة واضغط Enter')} aria-label={L('New task', 'مهمة جديدة')} dir="auto" />
          <div className="tk-add-opts">
            <div className="tk-pop">
              <button type="button" className={`tk-opt ${draftDue ? 'is-set' : ''}`} onClick={() => setPicking(v => !v)} title={L('Due date', 'الموعد')}>
                <Calendar size={15} />{draftDue && <span>{dueLabel(draftDue, ar)}</span>}
              </button>
              {picking && <DatePicker ar={ar} value={draftDue} onChange={setDraftDue} onClose={() => setPicking(false)} anchorClass="dp-end" />}
            </div>
            <button type="button" className={`tk-opt ${draftPrio ? 'is-set' : ''}`} data-p={draftPrio} onClick={cyclePrio} title={L('Priority', 'الأولوية')}>
              <Flag size={15} />{draftPrio && <span>{L(...P_LABEL[draftPrio])}</span>}
            </button>
            {onOpenComposer && <button type="button" className="tk-more" onClick={onOpenComposer}>{L('Habit, photo or voice', 'عادة، صورة أو صوت')}</button>}
          </div>
        </form>
      )}

      {todos.length > 0 && (
        <div className="tk-bar">
          <div className="tk-filters" role="tablist">
            {FILTERS.filter(([f]) => f === 'all' || counts[f] > 0 || filter === f).map(([f, en, a]) => (
              <button key={f} role="tab" aria-selected={filter === f} className={`${filter === f ? 'is-on' : ''} ${f === 'overdue' ? 'is-warn' : ''}`} onClick={() => chooseFilter(f)}>
                {L(en, a)}<em>{counts[f]}</em>
              </button>
            ))}
          </div>
          <div className="tk-pop" ref={sortRef}>
            <button type="button" className="tk-sort" onClick={() => setSortOpen(v => !v)} aria-expanded={sortOpen}><ArrowDownUp size={14} /> {L(...(SORTS.find(s => s[0] === sort)!.slice(1) as [string, string]))}</button>
            {sortOpen && (
              <div className="tk-menu tk-menu-end">
                {SORTS.map(([s, en, a]) => <button key={s} type="button" onClick={() => chooseSort(s)}><span>{L(en, a)}</span>{sort === s && <Check size={13} />}</button>)}
              </div>
            )}
          </div>
        </div>
      )}

      {active.length === 0 && done.length === 0 ? (
        <p className="tk-empty">{todos.length && filter !== 'all' ? L('Nothing here. Try another filter.', 'ما في شي هون. جرّب فلتر ثاني.') : emptyText || L('Nothing here yet. Add your first task above.', 'لسا ما في مهام. ضيف أول مهمة من فوق.')}</p>
      ) : (
        <>
          {active.length > 0 ? (
            <ul className="tk-list">{active.map(t => <TaskRow key={t.id} todo={t} open={open === t.id} onOpen={setOpen} actions={actions} today={today} ar={ar} lists={lists} />)}</ul>
          ) : <p className="tk-empty">{L('All done. Nice.', 'خلصت كلشي. عاش.')}</p>}
          {done.length > 0 && (
            <section className="tk-done">
              <button className="tk-done-toggle" onClick={() => setShowDone(v => !v)} aria-expanded={showDone}>
                <ChevronDown size={14} className={showDone ? 'is-up' : ''} /> {L('Completed', 'المنجزة')} <em>{done.length}</em>
              </button>
              {showDone && <ul className="tk-list">{done.map(t => <TaskRow key={t.id} todo={t} open={open === t.id} onOpen={setOpen} actions={actions} today={today} ar={ar} lists={lists} />)}</ul>}
            </section>
          )}
        </>
      )}
    </div>
  );
}
