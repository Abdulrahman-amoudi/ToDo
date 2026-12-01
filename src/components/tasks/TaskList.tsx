'use client';
// Task list for one list (or "Today"). Rows are memoised so ticking one task
// re-renders only that row; edits are applied optimistically by the parent.
import { memo, useMemo, useState } from 'react';
import { Calendar, ChevronDown, Flame, Mic, Plus, Repeat, Trash2, X } from 'lucide-react';
import type { Todo } from '@/types/todo';

type Priority = NonNullable<Todo['priority']>;
const PRIORITIES: Priority[] = ['high', 'medium', 'low'];
const P_LABEL: Record<Priority, string> = { high: 'High', medium: 'Medium', low: 'Low' };

export interface TaskActions {
  onToggle: (t: Todo) => void;
  onDelete: (id: string) => void;
  onPriority: (id: string, p: Priority | undefined) => void;
  onDue: (id: string, date: string | undefined) => void;
}

const fmtDue = (d: string) => new Date(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

const TaskRow = memo(function TaskRow({ todo, open, onOpen, actions, today }: {
  todo: Todo; open: boolean; onOpen: (id: string | null) => void; actions: TaskActions; today: string;
}) {
  const late = !todo.completed && !!todo.dueDate && todo.dueDate.split('T')[0] < today;
  const habit = !!todo.isHabit;
  const count = todo.habitCompletedCount || 0;
  const freq = todo.habitFrequency || 1;
  return (
    <li className={`tk-row ${todo.completed ? 'is-done' : ''} ${open ? 'is-open' : ''}`} data-late={late ? '1' : undefined}>
      <div className="tk-main">
        {habit && !todo.completed && freq > 1 ? (
          <button className="tk-habit" onClick={() => actions.onToggle(todo)} aria-label={`Log habit, ${count} of ${freq} done`}>
            <svg viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15" />{count > 0 && <circle cx="18" cy="18" r="15" style={{ strokeDasharray: `${(count / freq) * 94.2} 94.2` }} />}</svg>
            <span>{count}</span>
          </button>
        ) : (
          <button className="tk-check" data-on={todo.completed ? '1' : undefined} onClick={() => actions.onToggle(todo)}
            aria-label={todo.completed ? 'Mark as not done' : 'Mark as done'}>
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7" /></svg>
          </button>
        )}
        <button className="tk-body" onClick={() => onOpen(open ? null : todo.id)} aria-expanded={open}>
          <span className="tk-text" dir="auto">{todo.text}</span>
          <span className="tk-meta">
            {todo.priority && <span className="tk-prio" data-p={todo.priority}>{P_LABEL[todo.priority]}</span>}
            {habit && <span><Repeat size={11} /> {todo.habitDays?.length ? todo.habitDays.join(', ') : 'Daily'}{freq > 1 ? ` · ${count}/${freq}` : ''}</span>}
            {habit && (todo.habitStreak || 0) > 0 && <span className="tk-streak"><Flame size={11} /> {todo.habitStreak}d</span>}
            {!habit && todo.dueDate && <span className={late ? 'tk-late' : ''}><Calendar size={11} /> {late ? 'Overdue · ' : ''}{fmtDue(todo.dueDate)}</span>}
            {!!todo.attachments?.length && <span>{todo.attachments.length} attachment{todo.attachments.length > 1 ? 's' : ''}</span>}
          </span>
        </button>
        <ChevronDown size={16} className="tk-chev" aria-hidden="true" />
      </div>
      {open && (
        <div className="tk-detail">
          <div className="tk-field">
            <span>Priority</span>
            <div className="tk-seg" role="radiogroup" aria-label="Priority">
              {PRIORITIES.map(p => (
                <button key={p} role="radio" aria-checked={todo.priority === p} data-p={p} className={todo.priority === p ? 'is-on' : ''}
                  onClick={() => actions.onPriority(todo.id, todo.priority === p ? undefined : p)}>{P_LABEL[p]}</button>
              ))}
            </div>
          </div>
          {!habit && (
            <div className="tk-field">
              <span>Due</span>
              <input type="date" value={todo.dueDate ? todo.dueDate.split('T')[0] : ''} onChange={e => actions.onDue(todo.id, e.target.value || undefined)} />
              {todo.dueDate && <button className="tk-icon" onClick={() => actions.onDue(todo.id, undefined)} aria-label="Clear due date"><X size={14} /></button>}
            </div>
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
            <button className="tk-del" onClick={() => actions.onDelete(todo.id)}><Trash2 size={14} /> Delete task</button>
          </div>
        </div>
      )}
    </li>
  );
});

export default function TaskList({ todos, actions, onQuickAdd, onOpenComposer, emptyText = 'Nothing here yet. Add your first task above.' }: {
  todos: Todo[]; actions: TaskActions; onQuickAdd?: (text: string) => void; onOpenComposer?: () => void; emptyText?: string;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [showDone, setShowDone] = useState(false);
  const [draft, setDraft] = useState('');
  const today = new Date().toISOString().split('T')[0];

  const { active, done } = useMemo(() => {
    const rank = (t: Todo) => (t.priority === 'high' ? 0 : t.priority === 'medium' ? 1 : t.priority === 'low' ? 2 : 3);
    const byNewest = (a: Todo, b: Todo) => Number(b.id) - Number(a.id);
    const active = todos.filter(t => !t.completed).sort((a, b) => {
      const la = a.dueDate && a.dueDate.split('T')[0] < today ? 0 : 1;
      const lb = b.dueDate && b.dueDate.split('T')[0] < today ? 0 : 1;
      return la - lb || rank(a) - rank(b) || byNewest(a, b);
    });
    return { active, done: todos.filter(t => t.completed).sort(byNewest) };
  }, [todos, today]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text || !onQuickAdd) return;
    onQuickAdd(text);
    setDraft('');
  };

  return (
    <div className="tk">
      {onQuickAdd && (
        <form className="tk-add" onSubmit={submit}>
          <Plus size={18} aria-hidden="true" />
          <input className="tk-in" value={draft} onChange={e => setDraft(e.target.value)} placeholder="Add a task and press Enter" aria-label="New task" dir="auto" />
          {onOpenComposer && <button type="button" className="tk-more" onClick={onOpenComposer}>Habit, photo or voice</button>}
        </form>
      )}
      {active.length === 0 && done.length === 0 ? (
        <p className="tk-empty">{emptyText}</p>
      ) : (
        <>
          {active.length > 0 ? (
            <ul className="tk-list">{active.map(t => <TaskRow key={t.id} todo={t} open={open === t.id} onOpen={setOpen} actions={actions} today={today} />)}</ul>
          ) : <p className="tk-empty">All done. Nice.</p>}
          {done.length > 0 && (
            <section className="tk-done">
              <button className="tk-done-toggle" onClick={() => setShowDone(v => !v)} aria-expanded={showDone}>
                <ChevronDown size={14} className={showDone ? 'is-up' : ''} /> Completed <em>{done.length}</em>
              </button>
              {showDone && <ul className="tk-list">{done.map(t => <TaskRow key={t.id} todo={t} open={open === t.id} onOpen={setOpen} actions={actions} today={today} />)}</ul>}
            </section>
          )}
        </>
      )}
    </div>
  );
}
