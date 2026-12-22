import { useEffect } from 'react'
import { usePulso } from './comum.tsx'
import { useDados } from './kit/api.ts'
import { useRota } from './kit/rota.ts'
import { Casca, Vazio } from './kit/ui.tsx'
import { TrocarOperador, Turno } from './operador.tsx'
import { Coleta } from './telas/Coleta.tsx'
import { Conferencia } from './telas/Conferencia.tsx'
import { Etiquetas } from './telas/Etiquetas.tsx'
import { Faltas } from './telas/Faltas.tsx'
import { FilaConferencia } from './telas/FilaConferencia.tsx'
import { Galpao } from './telas/Galpao.tsx'
import { Ondas } from './telas/Ondas.tsx'
import { Pedido } from './telas/Pedido.tsx'
import { Pedidos } from './telas/Pedidos.tsx'
import { Quadro } from './telas/Quadro.tsx'
import { Romaneio } from './telas/Romaneio.tsx'
import { Romaneios } from './telas/Romaneios.tsx'
import { Tv } from './telas/Tv.tsx'

function Tela() {
  const { partes: [area, texto, sub] } = useRota()
  const id = Number(texto)
  const comId = Number.isInteger(id) && id > 0
  switch (area) {
    case undefined: return <Quadro />
    case 'ondas': return comId ? <Coleta key={id} id={id} /> : <Ondas />
    case 'conferencia': return comId ? <Conferencia key={id} id={id} /> : <FilaConferencia />
    case 'faltas': return <Faltas />
    case 'romaneios': return comId ? <Romaneio key={id} id={id} /> : <Romaneios />
    case 'pedidos': return !comId ? <Pedidos /> : sub === 'etiquetas' ? <Etiquetas key={id} id={id} /> : <Pedido key={id} id={id} />
    case 'galpao': return <Galpao />
    default: return <Vazio>Tela não encontrada</Vazio>
  }
}

function Moldura() {
  const { caminho } = useRota()
  const { dados, recarregar } = useDados<Record<'coleta' | 'conferencia' | 'faltas' | 'embarque', number>>('/api/contagens')
  usePulso(recarregar)
  useEffect(() => { void recarregar() }, [caminho, recarregar])
  return (
    <Casca nome="WMS Expedição" rodape={<TrocarOperador />} itens={[
      { para: '/', rotulo: 'Quadro' },
      { para: '/ondas', rotulo: 'Coleta', conta: dados?.coleta ?? 0 },
      { para: '/conferencia', rotulo: 'Conferência', conta: dados?.conferencia ?? 0 },
      { para: '/faltas', rotulo: 'Faltas', conta: dados?.faltas ?? 0 },
      { para: '/romaneios', rotulo: 'Embarque', conta: dados?.embarque ?? 0 },
      { para: '/pedidos', rotulo: 'Pedidos' },
      { para: '/galpao', rotulo: 'Galpão' },
      { para: '/tv', rotulo: 'TV' },
    ]}>
      <Tela />
    </Casca>
  )
}

export function App() {
  const { caminho } = useRota()
  return caminho === '/tv' ? <Tv /> : <Turno><Moldura /></Turno>
}
