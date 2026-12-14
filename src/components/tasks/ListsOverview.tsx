'use client';
// All lists at a glance: open one, rename it, switch its type, delete it, or make a new one.
import { memo, useEffect, useRef, useState } from 'react';
import { BookOpen, CheckSquare, MoreHorizontal, Plus } from 'lucide-react';
import type { Category, ListType, Todo } from '@/types/todo';
import { useTr } from '@/lib/i18n/useLanguage';

export interface ListActions {
  onOpen: (c: Category) => void;
  onRename: (id: string, name: string) => void;
  onSetType: (id: string, type: ListType) => void;
  onDelete: (id: string) => void;
  onCreate: (name: string, type: ListType) => void;
}

const ListCard = memo(function ListCard({ cat, open, done, actions }: { cat: Category; open: number; done: number; actions: ListActions }) {
  const tr = useTr();
  const [menu, setMenu] = useState(false);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(cat.name);
  const ref = useRef<HTMLLIElement>(null);
  const study = cat.type === 'study';
  const total = open + done;

  useEffect(() => {
    if (!menu) return;
    const close = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setMenu(false); };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [menu]);

  const save = () => {
    const n = name.trim();
    if (n && n !== cat.name) actions.onRename(cat.id, n);
    else setName(cat.name);
    setEditing(false);
  };

  return (
    <li ref={ref} className="ls-card" data-type={study ? 'study' : 'todo'}>
      <button className="ls-hit" onClick={() => !editing && actions.onOpen(cat)} aria-label={`Open ${cat.name}`} />
      <div className="ls-top">
        <span className="ls-icon">{study ? <BookOpen size={17} /> : <CheckSquare size={17} />}</span>
        <button className="ls-menu-btn" onClick={() => setMenu(v => !v)} aria-label={`Options for ${cat.name}`} aria-expanded={menu}><MoreHorizontal size={18} /></button>
      </div>
      {editing ? (
        <form onSubmit={e => { e.preventDefault(); save(); }} className="ls-edit">
          <input autoFocus value={name} onChange={e => setName(e.target.value)} onBlur={save} aria-label="List name" dir="auto" />
        </form>
      ) : <h3 className="ls-name" dir="auto">{cat.name}</h3>}
      <p className="ls-sub">{study ? tr('Study workspace', 'مساحة دراسة') : total ? tr(`${open} open · ${done} done`, `${open} مفتوحة · ${done} منجزة`) : tr('Empty', 'فاضية')}</p>
      {!study && total > 0 && <div className="ls-bar"><span style={{ width: `${(done / total) * 100}%` }} /></div>}
      {menu && (
        <div className="ls-menu" role="menu">
          <button role="menuitem" onClick={() => { setMenu(false); setEditing(true); }}>{tr('Rename', 'إعادة تسمية')}</button>
          <button role="menuitem" onClick={() => { setMenu(false); actions.onSetType(cat.id, study ? 'todo' : 'study'); }}>{study ? tr('Make it a task list', 'حوّلها لقائمة مهام') : tr('Make it a study list', 'حوّلها لقائمة دراسة')}</button>
          {cat.id !== 'default' && <button role="menuitem" className="is-danger" onClick={() => { setMenu(false); actions.onDelete(cat.id); }}>{tr('Delete list', 'احذف القائمة')}</button>}
        </div>
      )}
    </li>
  );
});

export default function ListsOverview({ categories, todos, actions }: { categories: Category[]; todos: Todo[]; actions: ListActions }) {
  const tr = useTr();
  const [name, setName] = useState('');
  const [type, setType] = useState<ListType>('todo');
  const counts = (id: string) => {
    let open = 0, done = 0;
    for (const t of todos) if (t.categoryId === id) t.completed ? done++ : open++;
    return { open, done };
  };
  return (
    <div className="ls">
      <ul className="ls-grid">
        {categories.map(c => { const { open, done } = counts(c.id); return <ListCard key={c.id} cat={c} open={open} done={done} actions={actions} />; })}
      </ul>
      <form className="ls-new" onSubmit={e => { e.preventDefault(); const n = name.trim(); if (!n) return; actions.onCreate(n, type); setName(''); }}>
        <Plus size={18} aria-hidden="true" />
        <input className="tk-in" value={name} onChange={e => setName(e.target.value)} placeholder={tr('New list name', 'اسم قائمة جديدة')} aria-label="New list name" dir="auto" />
        <div className="tk-seg" role="radiogroup" aria-label="List type">
          {(['todo', 'study'] as const).map(v => (
            <button type="button" key={v} role="radio" aria-checked={type === v} className={type === v ? 'is-on is-plain' : ''} onClick={() => setType(v)}>{v === 'todo' ? tr('Tasks', 'مهام') : tr('Study', 'دراسة')}</button>
          ))}
        </div>
        <button type="submit" className="vs-btn is-primary" disabled={!name.trim()}>{tr('Create', 'إنشاء')}</button>
      </form>
    </div>
  );
}
