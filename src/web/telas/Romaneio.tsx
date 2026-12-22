import { useState } from 'react'
import { lerPlaca, type ResultadoCarga } from '../../core/romaneio.ts'
import type { RomaneioVisto } from '../../server/servicos/embarque.ts'
import { hora, Leitor, plural, Prazo, quilos, usePulso } from '../comum.tsx'
import { api, useDados } from '../kit/api.ts'
import { data } from '../kit/formato.ts'
import { Botao, Campo, Cartao, Dialogo, Estado, Selo, Tabela, tentar, Topo } from '../kit/ui.tsx'
import { useTurno } from '../operador.tsx'

export function Romaneio({ id }: { id: number }) {
  const { eu } = useTurno()
  const { dados: r, recarregar, ...estado } = useDados<RomaneioVisto>(`/api/romaneios/${id}`)
  usePulso(recarregar)
  const [fechando, setFechando] = useState(false)
  if (!r) return <Estado {...estado}>{null}</Estado>
  const aberto = !r.fechadoEm
  const chao = r.lista.filter((v) => !v.carregado)
  const bipar = async (texto: string) => {
    const x = await api<ResultadoCarga>(`/api/romaneios/${id}/volumes`, 'POST', { texto })
    await recarregar()
    return { bom: x.tipo === 'ok', mensagem: x.mensagem }
  }
  const retirar = async (volumeId: number) => { await tentar(() => api(`/api/romaneios/${id}/retirar`, 'POST', { volumeId })); await recarregar() }
  const partido = new Set(r.partidos.map((p) => p.pedido))
  // O próximo a simular é o que completa um pedido partido, se houver.
  const proximo = chao.find((v) => partido.has(v.pedido)) ?? chao[0]

  return (
    <>
      <Topo titulo={`Romaneio ${id}`} sub={<>{r.transportadora} · doca {r.doca}{aberto ? '' : ` · fechado ${data(r.fechadoEm!)} ${hora(r.fechadoEm!)}`}</>}>
        <Botao onClick={() => print()}>Imprimir</Botao>
        {aberto && <Botao tipo="primario" disabled={!r.volumes || r.partidos.length > 0} onClick={() => setFechando(true)}>Fechar romaneio</Botao>}
      </Topo>
      {aberto && <div className="so-tela"><Leitor rotulo="Bipe a etiqueta" exemplo={proximo?.codigo} aoBipar={bipar} /></div>}
      <div className="caminhao" role="img" aria-label={`${r.volumes} volumes no caminhão, ${chao.length} no chão`}>
        <div className="bau">{r.lista.filter((v) => v.carregado).map((v) => <i key={v.id} className={partido.has(v.pedido) ? 'caixa caixa-partida' : 'caixa'} title={v.codigo}>{String(v.pedido).slice(-3)}</i>)}{chao.map((v) => <i key={v.id} className="caixa caixa-vaga" title={v.codigo}>{String(v.pedido).slice(-3)}</i>)}</div>
        <div className="cabine"><i /></div>
        <dl><div><dt>Volumes</dt><dd>{r.volumes}</dd></div><div><dt>Pedidos</dt><dd>{r.pedidos}</dd></div><div><dt>Peso</dt><dd>{quilos(r.pesoG)}</dd></div></dl>
      </div>
      {r.partidos.map((p) => <div key={p.pedido} className="erro">Pedido {p.pedido}: {p.carregados} de {p.total} volumes no caminhão</div>)}
      <Cartao titulo="Volumes" acao={aberto && chao.length > 0 && <Selo tom="aviso">{plural(chao.length, 'volume', 'volumes')} no chão</Selo>}>
        <Tabela linhas={r.lista} chave={(v) => v.id} vazio="Nenhum volume conferido" colunas={[
          { titulo: 'Pedido', ver: (v) => <a href={`#/pedidos/${v.pedidoId}`}><b>{v.pedido}</b></a> },
          { titulo: 'Volume', ver: (v) => `${v.numero}/${v.total}` },
          { titulo: 'Código', ver: (v) => <code>{v.codigo}</code> },
          { titulo: 'Destino', ver: (v) => <>{v.cliente}<small>{v.cidade} · {v.uf}</small></> },
          { titulo: 'Peso', num: true, ver: (v) => quilos(v.pesoG) },
          { titulo: 'Corte', num: true, ver: (v) => aberto ? <Prazo corteEm={v.corteEm} /> : hora(v.corteEm) },
          { titulo: '', num: true, ver: (v) => !aberto ? null : v.carregado ? <Botao pequeno onClick={() => retirar(v.id)}>Retirar</Botao> : <Selo>No chão</Selo> },
        ]} />
      </Cartao>
      <div className="assinatura"><p>Motorista: {r.motorista ?? ''}</p><p>Placa: {r.placa ?? ''}</p><p>Conferido por: {r.fechadoPor ?? ''}</p></div>
      {fechando && <Fechar aoFechar={() => setFechando(false)} chao={chao.length} aoConfirmar={async (f) => {
        if (await tentar(() => api(`/api/romaneios/${id}/fechar`, 'POST', { operadorId: eu.id, ...f }), 'Romaneio fechado')) setFechando(false)
        await recarregar()
      }} />}
    </>
  )
}

function Fechar(p: { chao: number; aoFechar: () => void; aoConfirmar: (f: { motorista: string; placa: string }) => void }) {
  const [motorista, setMotorista] = useState('')
  const [placa, setPlaca] = useState('')
  const ok = motorista.trim() && lerPlaca(placa)
  return (
    <Dialogo titulo="Fechar romaneio" aoFechar={p.aoFechar} pe={<Botao tipo="primario" disabled={!ok} onClick={() => p.aoConfirmar({ motorista, placa })}>Fechar e expedir</Botao>}>
      {p.chao > 0 && <Selo tom="aviso">{plural(p.chao, 'volume fica', 'volumes ficam')} no chão</Selo>}
      <Campo rotulo="Motorista">{(id) => <input id={id} autoFocus maxLength={60} value={motorista} onChange={(e) => setMotorista(e.target.value)} />}</Campo>
      <Campo rotulo="Placa">{(id) => <input id={id} maxLength={8} placeholder="ABC1D23" value={placa} onChange={(e) => setPlaca(e.target.value.toUpperCase())} />}</Campo>
    </Dialogo>
  )
}
