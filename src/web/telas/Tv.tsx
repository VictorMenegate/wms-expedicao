import { duracao, horaLocal } from '../../core/corte.ts'
import { NOME_STATUS, STATUS } from '../../core/fluxo.ts'
import type { PainelTv } from '../../server/servicos/pedidos.ts'
import { plural, PortaDoca, useAgora, usePulso } from '../comum.tsx'
import { useDados } from '../kit/api.ts'
import { iniciais } from '../operador.tsx'

export function Tv() {
  const agora = useAgora(1000)
  const { dados, erro, recarregar } = useDados<PainelTv>('/api/tv')
  usePulso(recarregar, 5000)
  return (
    <main className="tv">
      <header><a href="#/" aria-label="Voltar ao quadro">Expedição</a><time>{horaLocal(agora)}</time></header>
      {erro && <p className="tv-alerta">Sem conexão</p>}
      {dados && (
        <>
          <div className="docas">{dados.docas.map((d) => <PortaDoca key={d.transportadoraId} doca={d} agora={agora} />)}</div>
          <ol className="esteira">{STATUS.map((s) => <li key={s}><i className={`etapa-${s}`} /><strong>{dados.conta[s]}</strong><span>{NOME_STATUS[s]}</span></li>)}</ol>
          <div className="tv-pe">
            <section>
              {dados.frentes.map((f) => (
                <div key={f.nome + f.etapa} className="frente"><span className="iniciais">{iniciais(f.nome)}</span><div><b>{f.nome}</b><small>{f.etapa} · {plural(f.pedidos, 'pedido', 'pedidos')}</small></div><progress max={f.unidades} value={f.feitas} aria-label={`Andamento de ${f.nome}`} /></div>
              ))}
              {!dados.frentes.length && <p className="mudo">Ninguém em coleta ou conferência</p>}
            </section>
            <section className="tv-avisos">
              {dados.atrasados.slice(0, 3).map((a) => <p key={a.numero} className="tv-alerta"><b>{a.numero}</b> atrasado {duracao(a.minutos)} · {NOME_STATUS[a.status]}</p>)}
              {dados.faltas > 0 && <p className="tv-alerta">{plural(dados.faltas, 'pedido com falta', 'pedidos com falta')}</p>}
              <p>{dados.conta.expedido ? `${dados.noPrazo} de ${dados.conta.expedido} expedidos no prazo` : 'Nada expedido hoje'}</p>
            </section>
          </div>
        </>
      )}
    </main>
  )
}
