import { useState } from 'react'
import { caminhoAPe } from '../../core/enderecos.ts'
import type { OndaVista } from '../../server/servicos/separacao.ts'
import { Leitor, Placa, plural, Prazo, usePulso } from '../comum.tsx'
import { api, useDados } from '../kit/api.ts'
import { ir } from '../kit/rota.ts'
import { Botao, Cartao, Estado, Selo, tentar, Topo } from '../kit/ui.tsx'
import { useTurno } from '../operador.tsx'

export function Coleta({ id }: { id: number }) {
  const { eu } = useTurno()
  const { dados: onda, recarregar, ...estado } = useDados<OndaVista>(`/api/ondas/${id}`)
  usePulso(recarregar)
  const [escolhida, setEscolhida] = useState<number | null>(null)
  if (!onda) return <Estado {...estado}>{null}</Estado>

  const minha = onda.separadorId === eu.id && !onda.encerradaEm
  const atual = onda.paradas.find((p) => p.produtoId === escolhida && p.pendente > 0) ?? onda.paradas.find((p) => p.pendente > 0)
  const total = onda.paradas.reduce((s, p) => s + p.quantidade, 0)
  const resta = onda.paradas.reduce((s, p) => s + p.pendente, 0)
  const agir = async (acao: string, ok: string, destino?: string) => {
    if (await tentar(() => api(`/api/ondas/${id}/${acao}`, 'POST', { operadorId: eu.id }), ok) && destino) ir(destino)
    else void recarregar()
  }

  return (
    <>
      <Topo titulo={`Onda ${id}`} sub={<>{onda.separador} · {plural(onda.pedidos.length, 'pedido', 'pedidos')} · {onda.encerradaEm ? (onda.resultado === 'concluida' ? 'Concluída' : 'Devolvida') : `${total - resta} de ${total} un.`}</>}>
        {!onda.encerradaEm && !minha && eu.supervisor && <Botao onClick={() => agir('assumir', 'Onda assumida')}>Assumir</Botao>}
        {!onda.encerradaEm && (minha || eu.supervisor) && <Botao onClick={() => agir('devolver', 'Onda devolvida', '/')}>Devolver</Botao>}
        {minha && <Botao tipo="primario" disabled={resta > 0} onClick={() => agir('concluir', 'Coleta concluída', '/conferencia')}>Concluir</Botao>}
      </Topo>
      <div className="coleta">
        <div className="coleta-agora">
          {minha && atual && <ParadaAtual onda={onda} parada={atual} aoMudar={async () => { setEscolhida(null); await recarregar() }} />}
          {minha && !atual && <Cartao className="fim"><strong>Tudo coletado</strong><Botao tipo="primario" onClick={() => agir('concluir', 'Coleta concluída', '/conferencia')}>Concluir</Botao></Cartao>}
          {!minha && !onda.encerradaEm && <Cartao>Coleta com {onda.separador}</Cartao>}
          <Cartao titulo="Caixas do carrinho">
            <ul className="carrinho">
              {onda.pedidos.map((p) => (
                <li key={p.id}><b>{p.caixa}</b><div><a href={`#/pedidos/${p.id}`}>{p.numero}</a><small>{p.cliente}</small></div>{!onda.encerradaEm && <Prazo corteEm={p.corteEm} />}</li>
              ))}
            </ul>
          </Cartao>
        </div>
        <div className="coleta-rota">
          {onda.paradas.length > 0 && (
            <Cartao titulo="Rota" acao={<small className="mudo">{Math.round(onda.rota.onda)} m{onda.pedidos.length > 1 && ` · ${Math.round(onda.rota.avulso)} m pedido a pedido`}</small>}>
              <Mapa onda={onda} atual={onda.encerradaEm ? undefined : atual?.produtoId} />
            </Cartao>
          )}
          <Cartao titulo="Paradas">
            <ol className="paradas">
              {onda.paradas.map((p, i) => (
                <li key={p.produtoId} className={p.pendente === 0 ? 'feita' : ''} aria-current={p === atual && !onda.encerradaEm ? 'step' : undefined}>
                  <button type="button" disabled={!minha || p.pendente === 0} onClick={() => setEscolhida(p.produtoId)}>
                    <span className="ordem">{i + 1}</span><Placa e={p.endereco} />
                    <span className="cresce">{p.nome}</span>
                    {p.falta > 0 && <Selo tom="ruim">Falta {p.falta}</Selo>}
                    <b>{p.coletado}/{p.quantidade}</b>
                  </button>
                </li>
              ))}
            </ol>
          </Cartao>
        </div>
      </div>
    </>
  )
}

function ParadaAtual({ onda, parada, aoMudar }: { onda: OndaVista; parada: OndaVista['paradas'][number]; aoMudar: () => Promise<void> }) {
  const { eu } = useTurno()
  // O ajuste vale só para a parada em que foi feito. O leitor continua montado de uma para a outra, sem perder o foco.
  const chave = `${parada.produtoId}-${parada.pendente}`
  const [ajuste, setAjuste] = useState({ chave, achei: parada.pendente, faltou: false })
  const { achei, faltou } = ajuste.chave === chave ? ajuste : { achei: parada.pendente, faltou: false }
  const setAchei = (n: number) => setAjuste({ chave, achei: n, faltou: faltou && n < parada.pendente })
  const enviar = async (texto?: string) => {
    await api(`/api/ondas/${onda.id}/coletas`, 'POST', {
      operadorId: eu.id, produtoId: parada.produtoId, quantidade: achei, pendente: parada.pendente, faltou: faltou || achei === 0, ...(texto ? { texto } : {}),
    })
    await aoMudar()
    return { bom: true, mensagem: `${parada.nome} · ${achei} un.` }
  }
  return (
    <Cartao className="agora">
      <div className="agora-topo"><Placa e={parada.endereco} grande /><div><h2>{parada.nome}</h2><p className="mudo">{parada.sku} · saldo {parada.saldo}</p></div></div>
      <div className="passo">
        <Botao aria-label="Menos" disabled={achei === 0} onClick={() => setAchei(achei - 1)}>−</Botao>
        <output><b>{achei}</b> de {parada.pendente}</output>
        <Botao aria-label="Mais" disabled={achei === parada.pendente} onClick={() => setAchei(achei + 1)}>+</Botao>
        {achei > 0 && achei < parada.pendente && <label className="linha-flex"><input type="checkbox" checked={faltou} onChange={(e) => setAjuste({ chave, achei, faltou: e.target.checked })} />O resto faltou</label>}
      </div>
      {achei > 0
        ? <Leitor rotulo="Bipe o produto" exemplo={parada.ean} aoBipar={(t) => enviar(t)} />
        : <Botao tipo="perigo" onClick={() => tentar(() => enviar(), 'Falta registrada')}>Registrar falta de {parada.pendente}</Botao>}
      <div className="repartir">
        {parada.linhas.filter((l) => l.quantidade > l.coletado + l.falta).map((l) => <span key={l.itemId}>Caixa <b>{l.caixa}</b><strong>{l.quantidade - l.coletado - l.falta}</strong></span>)}
      </div>
    </Cartao>
  )
}

const X = 78
const Y = 34
/** Planta vista de cima: a linha é o caminho a pé, os números são a ordem das paradas. */
function Mapa({ onda, atual }: { onda: OndaVista; atual: number | undefined }) {
  const { ruas, modulos } = onda.planta
  const x = (r: number) => 46 + r * X
  const y = (m: number) => 22 + (modulos + 1 - m) * Y
  const pontos = caminhoAPe(onda.paradas.map((p) => p.endereco), modulos)
  const noModulo = new Map<string, number>()
  return (
    <svg className="mapa" viewBox={`0 0 ${ruas * X + 14} ${(modulos + 1) * Y + 48}`} role="img" aria-label="Rota de coleta">
      {Array.from({ length: ruas }, (_, r) => (
        <g key={r}>
          {Array.from({ length: modulos }, (_, m) => <g key={m}><rect className="estante" x={x(r) - 31} y={y(m + 1) - 13} width="17" height="26" rx="2" /><rect className="estante" x={x(r) + 14} y={y(m + 1) - 13} width="17" height="26" rx="2" /></g>)}
          <text x={x(r)} y={y(0) + 21} textAnchor="middle">{String.fromCharCode(65 + r)}</text>
        </g>
      ))}
      <polyline className="trajeto" points={pontos.map((p) => `${x(p.rua)},${y(p.modulo)}`).join(' ')} />
      {onda.paradas.map((p, i) => {
        const chave = `${p.endereco.rua}${p.endereco.modulo}`
        const n = noModulo.get(chave) ?? 0
        noModulo.set(chave, n + 1)
        return (
          <g key={p.produtoId} className={`marco ${p.pendente === 0 ? 'marco-feito' : ''} ${p.produtoId === atual ? 'marco-atual' : ''}`} transform={`translate(${x(p.endereco.rua.charCodeAt(0) - 65) + n * 18},${y(p.endereco.modulo)})`}>
            <circle r="10" /><text y="4" textAnchor="middle">{i + 1}</text>
          </g>
        )
      })}
    </svg>
  )
}
