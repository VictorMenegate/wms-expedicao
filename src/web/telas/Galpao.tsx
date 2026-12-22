import { useState } from 'react'
import { escreverEndereco } from '../../core/enderecos.ts'
import type { Posicao } from '../../server/servicos/galpao.ts'
import { agrupar, Placa, usePulso } from '../comum.tsx'
import { api, useDados } from '../kit/api.ts'
import { Botao, Campo, Cartao, Dialogo, Estado, tentar, Topo } from '../kit/ui.tsx'

const situacao = (p: Posicao) => (p.produtoId === null ? 'livre' : p.saldo < p.reservado ? 'falta' : p.saldo === 0 ? 'zerado' : 'ok')

export function Galpao() {
  const { dados, recarregar, ...estado } = useDados<Posicao[]>('/api/galpao')
  usePulso(recarregar)
  const [aberta, setAberta] = useState<number | null>(null)
  const [busca, setBusca] = useState('')
  const posicoes = dados ?? []
  const termo = busca.trim().toLowerCase()
  const acha = (p: Posicao) => !termo || [p.nome, p.sku, p.ean, escreverEndereco(p)].some((t) => t?.toLowerCase().includes(termo))
  const alvo = posicoes.find((p) => p.id === aberta)
  return (
    <>
      <Topo titulo="Galpão"><input type="search" aria-label="Buscar" placeholder="Produto, código ou endereço" value={busca} onChange={(e) => setBusca(e.target.value)} /></Topo>
      <Estado {...estado}>
        <div className="legenda"><span><i className="pos-ok" />Com saldo</span><span><i className="pos-falta" />Saldo menor que o reservado</span><span><i className="pos-zerado" />Zerado</span><span><i className="pos-livre" />Livre</span></div>
        <div className="ruas">
          {agrupar(posicoes, (p) => p.rua).map(([rua, ps]) => (
            <Cartao key={rua} titulo={`Rua ${rua}`}>
              <div className="rolagem"><div className="prateleiras">
                {ps.map((p) => (
                  <button type="button" key={p.id} className={`pos pos-${situacao(p)} ${acha(p) ? '' : 'pos-fora'}`} style={{ gridColumn: p.modulo, gridRow: 4 - p.nivel }} onClick={() => setAberta(p.id)}>
                    <small>{String(p.modulo).padStart(2, '0')}-{p.nivel}</small><span>{p.nome ?? 'Livre'}</span>{p.produtoId !== null && <b>{p.saldo}</b>}
                  </button>
                ))}
              </div></div>
            </Cartao>
          ))}
        </div>
      </Estado>
      {alvo && <Detalhe key={alvo.id} p={alvo} livres={posicoes.filter((x) => x.produtoId === null)} aoFechar={() => setAberta(null)} aoMudar={recarregar} />}
    </>
  )
}

function Detalhe(d: { p: Posicao; livres: Posicao[]; aoFechar: () => void; aoMudar: () => Promise<void> }) {
  const { p } = d
  const [saldo, setSaldo] = useState(String(p.saldo))
  const [destino, setDestino] = useState('')
  const enviar = async (rota: string, corpo: object, ok: string) => {
    if (await tentar(() => api(`/api/enderecos/${p.id}/${rota}`, 'POST', corpo), ok)) d.aoFechar()
    await d.aoMudar()
  }
  return (
    <Dialogo titulo={p.nome ?? 'Endereço livre'} aoFechar={d.aoFechar}>
      <div className="linha-flex"><Placa e={p} />{p.produtoId !== null && <span className="mudo">{p.sku} · {p.ean} · {p.reservado} reservados</span>}</div>
      {p.produtoId !== null && (
        <>
          <div className="junto"><Campo rotulo="Contagem">{(id) => <input id={id} inputMode="numeric" value={saldo} onChange={(e) => setSaldo(e.target.value)} />}</Campo>
            <Botao disabled={!/^\d{1,5}$/.test(saldo)} onClick={() => enviar('contagem', { saldo: Number(saldo) }, 'Saldo atualizado')}>Salvar</Botao></div>
          <div className="junto"><Campo rotulo="Mover para">{(id) => <select id={id} value={destino} onChange={(e) => setDestino(e.target.value)}><option value="">Escolha</option>{d.livres.map((l) => <option key={l.id} value={l.id}>{escreverEndereco(l)}</option>)}</select>}</Campo>
            <Botao disabled={!destino} onClick={() => enviar('mover', { destinoId: Number(destino) }, 'Produto movido')}>Mover</Botao></div>
        </>
      )}
    </Dialogo>
  )
}
