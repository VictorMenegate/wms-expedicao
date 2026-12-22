import type { PedidoVisto } from '../../server/servicos/pedidos.ts'
import { CodigoBarras, hora, quilos } from '../comum.tsx'
import { useDados } from '../kit/api.ts'
import { data } from '../kit/formato.ts'
import { ir } from '../kit/rota.ts'
import { Botao, Estado, Topo, Vazio } from '../kit/ui.tsx'

export function Etiquetas({ id }: { id: number }) {
  const { dados: p, ...estado } = useDados<PedidoVisto>(`/api/pedidos/${id}`)
  if (!p) return <Estado {...estado}>{null}</Estado>
  const prontos = p.volumes.filter((v) => v.pesoG !== null)
  return (
    <>
      <Topo titulo={`Etiquetas ${p.numero}`}>
        <Botao onClick={() => ir(`/pedidos/${id}`)}>Pedido</Botao>
        {prontos.length > 0 && <Botao tipo="primario" onClick={() => print()}>Imprimir</Botao>}
      </Topo>
      {!prontos.length && <Vazio>Sem volume conferido</Vazio>}
      <div className="etiquetas">
        {prontos.map((v) => (
          <article key={v.id} className="etiqueta">
            <header><strong>{p.transportadora}</strong><b>Doca {p.doca}</b></header>
            <section><small>Destinatário</small><h2>{p.cliente}</h2><p>{p.cidade} · {p.uf}</p></section>
            <dl>
              <div><dt>Pedido</dt><dd>{p.numero}</dd></div><div><dt>Volume</dt><dd>{v.numero}/{prontos.length}</dd></div>
              <div><dt>Peso</dt><dd>{quilos(v.pesoG!)}</dd></div><div><dt>Corte</dt><dd>{data(p.corteEm).slice(0, 5)} {hora(p.corteEm)}</dd></div>
            </dl>
            <CodigoBarras texto={v.codigo} /><p className="codigo">{v.codigo}</p>
            <footer>Papelaria Aurora · CNPJ 11.222.333/0001-81</footer>
          </article>
        ))}
      </div>
    </>
  )
}
