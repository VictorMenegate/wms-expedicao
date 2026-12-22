import type { NaFila } from '../../server/servicos/pedidos.ts'
import { Prazo, usePulso } from '../comum.tsx'
import { api, useDados } from '../kit/api.ts'
import { ir } from '../kit/rota.ts'
import { Botao, Cartao, Estado, Selo, Tabela, tentar, Topo } from '../kit/ui.tsx'
import { useTurno } from '../operador.tsx'

export function FilaConferencia() {
  const { eu } = useTurno()
  const { dados, recarregar, ...estado } = useDados<NaFila[]>('/api/conferencia')
  usePulso(recarregar)
  const iniciar = async (p: NaFila) => {
    if (await tentar(() => api(`/api/pedidos/${p.id}/conferir`, 'POST', { operadorId: eu.id, versao: p.versao }))) ir(`/conferencia/${p.id}`)
    else void recarregar()
  }
  return (
    <>
      <Topo titulo="Conferência" />
      <Cartao>
        <Estado {...estado}>
          <Tabela linhas={dados ?? []} chave={(p) => p.id} vazio="Nada para conferir" colunas={[
            { titulo: 'Pedido', ver: (p) => <a href={`#/pedidos/${p.id}`}><b>{p.numero}</b></a> },
            { titulo: 'Corte', ver: (p) => <Prazo corteEm={p.corteEm} /> },
            { titulo: 'Cliente', ver: (p) => <>{p.cliente}<small>{p.transportadora} · {p.unidades} un.</small>{p.responsavel && <Selo tom="aviso">Com {p.responsavel}</Selo>}</> },
            {
              titulo: '', num: true, ver: (p) => p.status === 'em_conferencia' ? <Botao pequeno onClick={() => ir(`/conferencia/${p.id}`)}>{p.responsavel === eu.nome ? 'Continuar' : 'Ver'}</Botao>
                : p.faltaAberta ? <Botao pequeno onClick={() => ir('/faltas')}>Ver falta</Botao>
                  : p.separadores.includes(eu.id) ? <span className="mudo">Você separou</span>
                    : <Botao pequeno tipo="primario" onClick={() => iniciar(p)}>Conferir</Botao>,
            },
          ]} />
        </Estado>
      </Cartao>
    </>
  )
}
