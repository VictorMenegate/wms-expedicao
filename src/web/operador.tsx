import { createContext, useContext, useState, type ReactNode } from 'react'
import { useDados } from './kit/api.ts'
import { Estado } from './kit/ui.tsx'

export interface Operador { id: number; nome: string; supervisor: boolean }
interface Turno { eu: Operador; todos: Operador[]; trocar: (id: number) => void }
const Contexto = createContext<Turno | null>(null)
const CHAVE = 'wms-operador'

/** Terminal compartilhado: quem está nele fica guardado no aparelho. */
export function Turno(p: { children: ReactNode }) {
  const { dados, ...estado } = useDados<Operador[]>('/api/operadores')
  const [id, setId] = useState(() => Number(localStorage.getItem(CHAVE)) || 1)
  const eu = dados?.find((o) => o.id === id) ?? dados?.[0]
  if (!dados || !eu) return <main><Estado {...estado}>{null}</Estado></main>
  const trocar = (novo: number) => { localStorage.setItem(CHAVE, String(novo)); setId(novo) }
  return <Contexto value={{ eu, todos: dados, trocar }}>{p.children}</Contexto>
}
export const useTurno = () => useContext(Contexto)!

export function TrocarOperador() {
  const { eu, todos, trocar } = useTurno()
  return (
    <label className="cracha">
      <span className="iniciais" aria-hidden="true">{iniciais(eu.nome)}</span>
      <span className="so-leitor">Operador</span>
      <select value={eu.id} onChange={(e) => trocar(Number(e.target.value))}>
        {todos.map((o) => <option key={o.id} value={o.id}>{o.nome}{o.supervisor ? ' (supervisor)' : ''}</option>)}
      </select>
    </label>
  )
}
export const iniciais = (nome: string) => nome.split(' ').map((p) => p[0]).slice(0, 2).join('')
