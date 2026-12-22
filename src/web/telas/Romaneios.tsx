import type { Romaneios as Dados } from '../../server/servicos/embarque.ts'
import { hora, plural, Prazo, quilos, usePulso } from '../comum.tsx'
import { api, useDados } from '../kit/api.ts'
import { data } from '../kit/formato.ts'
import { ir } from '../kit/rota.ts'
import { Botao, Cartao, Estado, Selo, Tabela, tentar, Topo } from '../kit/ui.tsx'

export function Romaneios() {
  const { dados, recarregar, ...estado } = useDados<Dados>('/api/romaneios')
  usePulso(recarregar)
  const abrir = async (transportadoraId: number) => {
    await tentar(async () => ir(`/romaneios/${(await api<{ id: number }>('/api/romaneios', 'POST', { transportadoraId })).id}`))
    void recarregar()
  }
  return (
    <>
      <Topo titulo="Embarque" />
      <Estado {...estado}>
        <div className="grade g3">
          {dados?.prontos.map((t) => (
            <Cartao key={t.transportadoraId} titulo={`Doca ${t.doca}`} acao={t.corteEm && <Prazo corteEm={t.corteEm} />}>
              <div className="portao"><b>{t.transportadora}</b><span className="mudo">{t.volumes ? `${plural(t.volumes, 'volume', 'volumes')} no chão` : 'Chão livre'}</span>
                {t.aberto ? <Botao tipo="primario" onClick={() => ir(`/romaneios/${t.aberto}`)}>Continuar romaneio</Botao> : <Botao disabled={!t.volumes} onClick={() => abrir(t.transportadoraId)}>Abrir romaneio</Botao>}
              </div>
            </Cartao>
          ))}
        </div>
        <Cartao titulo="Romaneios">
          <Tabela linhas={dados?.romaneios ?? []} chave={(r) => r.id} aoAbrir={(r) => ir(`/romaneios/${r.id}`)} vazio="Nenhum romaneio" colunas={[
            { titulo: 'Nº', ver: (r) => <b>{r.id}</b> },
            { titulo: 'Transportadora', ver: (r) => r.transportadora },
            { titulo: 'Situação', ver: (r) => r.fechadoEm ? <Selo tom="bom">Fechado</Selo> : <Selo tom="aviso">Carregando</Selo> },
            { titulo: 'Pedidos', num: true, ver: (r) => r.pedidos },
            { titulo: 'Volumes', num: true, ver: (r) => r.volumes },
            { titulo: 'Peso', num: true, ver: (r) => quilos(r.pesoG) },
            { titulo: 'Motorista', ver: (r) => r.motorista && <>{r.motorista}<small>{r.placa}</small></> },
            { titulo: 'Fechamento', num: true, ver: (r) => r.fechadoEm && <>{hora(r.fechadoEm)}<small>{data(r.fechadoEm)}</small></> },
          ]} />
        </Cartao>
      </Estado>
    </>
  )
}
