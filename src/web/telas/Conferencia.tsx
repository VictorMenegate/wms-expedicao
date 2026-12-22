import { useState } from 'react'
import { NOMES_EMBALAGEM, pesoEstimado, pesoSuspeito, type Embalagem, type ResultadoBipe } from '../../core/conferencia.ts'
import type { PedidoVisto } from '../../server/servicos/pedidos.ts'
import { Leitor, plural, Prazo, quilos, usePulso } from '../comum.tsx'
import { api, useDados } from '../kit/api.ts'
import { ir } from '../kit/rota.ts'
import { Abas, Botao, Campo, Cartao, Dialogo, Estado, Selo, tentar, Topo, Vazio } from '../kit/ui.tsx'
import { useTurno } from '../operador.tsx'

const MOTIVOS = ['Item faltando na caixa', 'Item trocado', 'Produto avariado', 'Caixa trocada']

export function Conferencia({ id }: { id: number }) {
  const { eu } = useTurno()
  const { dados: p, recarregar, ...estado } = useDados<PedidoVisto>(`/api/pedidos/${id}`)
  usePulso(recarregar)
  const [volumeId, setVolumeId] = useState<number | null>(null)
  const [dialogo, setDialogo] = useState<'concluir' | 'recusar' | null>(null)
  if (!p) return <Estado {...estado}>{null}</Estado>
  if (p.status !== 'em_conferencia') return <><Topo titulo={`Pedido ${p.numero}`} /><Cartao className="fim"><strong>Fora de conferência</strong><Botao onClick={() => ir(`/pedidos/${id}`)}>Ver pedido</Botao></Cartao></>

  const minha = p.conferenteId === eu.id
  const volume = p.volumes.find((v) => v.id === volumeId) ?? p.volumes.at(-1)!
  const esperado = p.itens.reduce((s, i) => s + i.coletado, 0)
  const feito = p.itens.reduce((s, i) => s + i.conferido, 0)
  const ref = { operadorId: eu.id, versao: p.versao }
  const post = (rota: string, corpo: object) => api<{ id: number }>(`/api/pedidos/${id}/${rota}`, 'POST', corpo)
  const agir = async (fn: () => Promise<unknown>, ok?: string) => { await tentar(fn, ok); await recarregar() }

  const bipar = async (texto: string, chave: string) => {
    const r = await api<ResultadoBipe>(`/api/pedidos/${id}/bipes`, 'POST', { operadorId: eu.id, volumeId: volume.id, texto, chave })
    await recarregar()
    return { bom: r.tipo === 'ok', mensagem: r.mensagem }
  }
  const proximo = p.itens.find((i) => i.conferido < i.coletado)

  return (
    <>
      <Topo titulo={`Pedido ${p.numero}`} sub={<>{p.cliente} · {p.transportadora} · <Prazo corteEm={p.corteEm} /></>}>
        {!minha && <Selo tom="aviso">Com {p.conferente}</Selo>}
        {!minha && eu.supervisor && <Botao onClick={() => agir(() => post('assumir', ref), 'Conferência assumida')}>Assumir</Botao>}
        {(minha || eu.supervisor) && <Botao onClick={async () => { if (await tentar(() => post('largar', ref))) ir('/conferencia') }}>Largar</Botao>}
        {minha && <Botao tipo="perigo" onClick={() => setDialogo('recusar')}>Recusar</Botao>}
        {minha && <Botao tipo="primario" disabled={feito !== esperado} onClick={() => setDialogo('concluir')}>Concluir</Botao>}
      </Topo>
      <div className="mesa">
        <Cartao className="mesa-itens">
          {minha && <Leitor exemplo={proximo?.ean} aoBipar={bipar} rotulo="Bipe o item" />}
          <div className="placar"><b>{feito}</b><span>de {esperado}</span><progress max={esperado} value={feito} aria-label="Conferido" /></div>
          <ul className="itens">
            {p.itens.map((i) => (
              <li key={i.id} className={i.conferido === i.coletado ? 'item-ok' : ''}>
                <span className="conta">{i.conferido}<small>/{i.coletado}</small></span>
                <div className="cresce"><b>{i.nome}</b><small>{i.ean}</small></div>
                {i.falta > 0 && <Selo tom="aviso">Falta {i.falta}</Selo>}
              </li>
            ))}
          </ul>
        </Cartao>
        <Cartao titulo="Volumes" acao={minha && <Botao pequeno onClick={() => agir(async () => setVolumeId((await post('volumes', { operadorId: eu.id })).id))}>Novo volume</Botao>}>
          <Abas atual={String(volume.id)} aoTrocar={(v) => setVolumeId(Number(v))} itens={p.volumes.map((v) => ({ id: String(v.id), rotulo: `Volume ${v.numero}`, conta: v.itens.reduce((s, i) => s + i.quantidade, 0) }))} />
          {volume.itens.length ? (
            <ul className="itens">
              {volume.itens.map((i) => (
                <li key={i.itemId}><span className="conta">{i.quantidade}</span><div className="cresce">{i.nome}</div>
                  {minha && <Botao pequeno aria-label={`Tirar um ${i.nome}`} onClick={() => agir(() => post('tirar', { operadorId: eu.id, volumeId: volume.id, itemId: i.itemId }))}>Tirar 1</Botao>}
                </li>
              ))}
            </ul>
          ) : <Vazio>Volume vazio</Vazio>}
        </Cartao>
      </div>
      {dialogo === 'recusar' && (
        <Dialogo titulo="Recusar pedido" aoFechar={() => setDialogo(null)}>
          <div className="motivos">{MOTIVOS.map((m) => <Botao key={m} onClick={async () => { if (await tentar(() => post('recusar', { ...ref, motivo: m }), 'Voltou à separação')) ir('/conferencia') }}>{m}</Botao>)}</div>
          <p className="mudo">Fica valendo só o que foi bipado: {feito} de {plural(esperado, 'unidade', 'unidades')}.</p>
        </Dialogo>
      )}
      {dialogo === 'concluir' && <Fechar p={p} aoFechar={() => setDialogo(null)} aoConfirmar={async (volumes) => { if (await tentar(() => post('concluir', { ...ref, volumes }), 'Conferido')) ir(`/pedidos/${id}/etiquetas`) }} />}
    </>
  )
}

function Fechar(p: { p: PedidoVisto; aoFechar: () => void; aoConfirmar: (v: { id: number; pesoG: number; embalagem: Embalagem }[]) => Promise<void> }) {
  const cheios = p.p.volumes.filter((v) => v.itens.length)
  const [linhas, setLinhas] = useState(() => cheios.map((v) => {
    const embalagem: Embalagem = 'Caixa M'
    return { id: v.id, embalagem: embalagem as Embalagem, peso: String(pesoEstimado(v.itens, embalagem)) }
  }))
  const mudar = (id: number, m: Partial<(typeof linhas)[number]>) => setLinhas((ls) => ls.map((l) => (l.id === id ? { ...l, ...m } : l)))
  const gramas = (t: string) => (/^\d{1,6}$/.test(t.trim()) ? Number(t) : 0)
  return (
    <Dialogo titulo="Fechar volumes" aoFechar={p.aoFechar} pe={<Botao tipo="primario" disabled={linhas.some((l) => gramas(l.peso) < 1)} onClick={() => p.aoConfirmar(linhas.map((l) => ({ id: l.id, embalagem: l.embalagem, pesoG: gramas(l.peso) })))}>Concluir e etiquetar</Botao>}>
      {linhas.map((l, n) => {
        const estimado = pesoEstimado(cheios[n]!.itens, l.embalagem)
        return (
          <div key={l.id} className="pesagem">
            <b>Volume {n + 1}</b>
            <Campo rotulo="Embalagem">{(id) => <select id={id} value={l.embalagem} onChange={(e) => { const embalagem = e.target.value as Embalagem; mudar(l.id, { embalagem, peso: String(pesoEstimado(cheios[n]!.itens, embalagem)) }) }}>{NOMES_EMBALAGEM.map((e) => <option key={e}>{e}</option>)}</select>}</Campo>
            <Campo rotulo="Peso (g)">{(id) => <input id={id} inputMode="numeric" value={l.peso} onChange={(e) => mudar(l.id, { peso: e.target.value })} />}</Campo>
            {gramas(l.peso) > 0 && pesoSuspeito(gramas(l.peso), estimado) && <Selo tom="aviso">Esperado {quilos(estimado)}</Selo>}
          </div>
        )
      })}
    </Dialogo>
  )
}
