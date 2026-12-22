import type { OndaResumo } from '../../server/servicos/separacao.ts'
import { hora, usePulso } from '../comum.tsx'
import { useDados } from '../kit/api.ts'
import { data } from '../kit/formato.ts'
import { ir } from '../kit/rota.ts'
import { Botao, Cartao, Estado, Selo, Tabela, Topo } from '../kit/ui.tsx'

export function Ondas() {
  const { dados, recarregar, ...estado } = useDados<OndaResumo[]>('/api/ondas')
  usePulso(recarregar)
  return (
    <>
      <Topo titulo="Coleta"><Botao tipo="primario" onClick={() => ir('/')}>Nova onda</Botao></Topo>
      <Cartao>
        <Estado {...estado}>
          <Tabela linhas={dados ?? []} chave={(o) => o.id} aoAbrir={(o) => ir(`/ondas/${o.id}`)} vazio="Nenhuma onda" colunas={[
            { titulo: 'Onda', ver: (o) => <b>{o.id}</b> },
            { titulo: 'Separador', ver: (o) => o.separador },
            { titulo: 'Situação', ver: (o) => o.resultado === null ? <Selo tom="aviso">Em coleta</Selo> : o.resultado === 'concluida' ? <Selo tom="bom">Concluída</Selo> : <Selo>Devolvida</Selo> },
            { titulo: 'Pedidos', num: true, ver: (o) => o.pedidos },
            { titulo: 'Unidades', num: true, ver: (o) => o.unidades },
            { titulo: 'Coletado', ver: (o) => o.resultado === null ? <progress max={o.unidades} value={o.feitas} aria-label="Coletado" /> : null },
            { titulo: 'Início', num: true, ver: (o) => <>{hora(o.criadaEm)}<small>{data(o.criadaEm)}</small></> },
          ]} />
        </Estado>
      </Cartao>
    </>
  )
}
