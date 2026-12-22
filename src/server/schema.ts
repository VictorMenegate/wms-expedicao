import type { Db } from './db.ts'
import { popular } from './semente.ts'

export function criarTabelas(db: Db) {
  db.exec(`
CREATE TABLE IF NOT EXISTS operador (
  id INTEGER PRIMARY KEY, nome TEXT NOT NULL UNIQUE, supervisor INTEGER NOT NULL DEFAULT 0 CHECK (supervisor IN (0, 1))
);
CREATE TABLE IF NOT EXISTS transportadora (
  id INTEGER PRIMARY KEY, nome TEXT NOT NULL UNIQUE, doca INTEGER NOT NULL UNIQUE,
  corte TEXT NOT NULL CHECK (corte GLOB '[0-2][0-9]:[0-5][0-9]')
);
CREATE TABLE IF NOT EXISTS produto (
  id INTEGER PRIMARY KEY, sku TEXT NOT NULL UNIQUE, nome TEXT NOT NULL,
  ean TEXT NOT NULL UNIQUE CHECK (length(ean) = 13), peso_g INTEGER NOT NULL CHECK (peso_g > 0)
);
CREATE TABLE IF NOT EXISTS endereco (
  id INTEGER PRIMARY KEY, rua TEXT NOT NULL CHECK (rua GLOB '[A-Z]'),
  modulo INTEGER NOT NULL CHECK (modulo BETWEEN 1 AND 99), nivel INTEGER NOT NULL CHECK (nivel BETWEEN 1 AND 9),
  produto_id INTEGER UNIQUE REFERENCES produto(id), saldo INTEGER NOT NULL DEFAULT 0 CHECK (saldo >= 0),
  UNIQUE (rua, modulo, nivel), CHECK (produto_id IS NOT NULL OR saldo = 0)
);
CREATE TABLE IF NOT EXISTS onda (
  id INTEGER PRIMARY KEY, separador_id INTEGER NOT NULL REFERENCES operador(id),
  criada_em TEXT NOT NULL, encerrada_em TEXT, resultado TEXT CHECK (resultado IN ('concluida', 'devolvida')),
  CHECK ((encerrada_em IS NULL) = (resultado IS NULL))
);
CREATE TABLE IF NOT EXISTS pedido (
  id INTEGER PRIMARY KEY, numero INTEGER NOT NULL UNIQUE, canal TEXT NOT NULL,
  cliente TEXT NOT NULL, cidade TEXT NOT NULL, uf TEXT NOT NULL CHECK (length(uf) = 2),
  transportadora_id INTEGER NOT NULL REFERENCES transportadora(id),
  status TEXT NOT NULL DEFAULT 'aguardando'
    CHECK (status IN ('aguardando', 'em_separacao', 'separado', 'em_conferencia', 'conferido', 'expedido')),
  criado_em TEXT NOT NULL, corte_em TEXT NOT NULL,
  onda_id INTEGER REFERENCES onda(id), conferente_id INTEGER REFERENCES operador(id),
  retorno TEXT, expedido_em TEXT, versao INTEGER NOT NULL DEFAULT 1,
  CHECK (status <> 'em_separacao' OR onda_id IS NOT NULL),
  CHECK (status <> 'em_conferencia' OR conferente_id IS NOT NULL),
  CHECK ((status = 'expedido') = (expedido_em IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS pedido_fila ON pedido (status, corte_em);
CREATE INDEX IF NOT EXISTS pedido_onda ON pedido (onda_id);
CREATE TABLE IF NOT EXISTS onda_pedido (
  onda_id INTEGER NOT NULL REFERENCES onda(id), pedido_id INTEGER NOT NULL REFERENCES pedido(id),
  caixa INTEGER NOT NULL CHECK (caixa BETWEEN 1 AND 6),
  PRIMARY KEY (onda_id, pedido_id), UNIQUE (onda_id, caixa)
);
CREATE TABLE IF NOT EXISTS pedido_item (
  id INTEGER PRIMARY KEY, pedido_id INTEGER NOT NULL REFERENCES pedido(id), produto_id INTEGER NOT NULL REFERENCES produto(id),
  quantidade INTEGER NOT NULL CHECK (quantidade > 0), coletado INTEGER NOT NULL DEFAULT 0 CHECK (coletado >= 0),
  falta INTEGER NOT NULL DEFAULT 0 CHECK (falta >= 0), falta_aceita INTEGER NOT NULL DEFAULT 0 CHECK (falta_aceita IN (0, 1)),
  UNIQUE (pedido_id, produto_id), CHECK (coletado + falta <= quantidade)
);
CREATE TABLE IF NOT EXISTS pedido_separador (
  pedido_id INTEGER NOT NULL REFERENCES pedido(id), operador_id INTEGER NOT NULL REFERENCES operador(id),
  PRIMARY KEY (pedido_id, operador_id)
);
CREATE TABLE IF NOT EXISTS romaneio (
  id INTEGER PRIMARY KEY, transportadora_id INTEGER NOT NULL REFERENCES transportadora(id),
  aberto_em TEXT NOT NULL, fechado_em TEXT, fechado_por INTEGER REFERENCES operador(id), motorista TEXT, placa TEXT,
  CHECK (fechado_em IS NULL OR (fechado_por IS NOT NULL AND motorista IS NOT NULL AND placa IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS romaneio_aberto ON romaneio (transportadora_id) WHERE fechado_em IS NULL;
CREATE TABLE IF NOT EXISTS volume (
  id INTEGER PRIMARY KEY AUTOINCREMENT, pedido_id INTEGER NOT NULL REFERENCES pedido(id),
  numero INTEGER NOT NULL CHECK (numero > 0), embalagem TEXT NOT NULL DEFAULT 'Caixa M', peso_g INTEGER CHECK (peso_g > 0),
  romaneio_id INTEGER REFERENCES romaneio(id), UNIQUE (pedido_id, numero)
);
CREATE INDEX IF NOT EXISTS volume_romaneio ON volume (romaneio_id);
CREATE TABLE IF NOT EXISTS volume_item (
  volume_id INTEGER NOT NULL REFERENCES volume(id) ON DELETE CASCADE, item_id INTEGER NOT NULL REFERENCES pedido_item(id),
  quantidade INTEGER NOT NULL CHECK (quantidade > 0), PRIMARY KEY (volume_id, item_id)
);
CREATE INDEX IF NOT EXISTS volume_item_item ON volume_item (item_id);
CREATE TABLE IF NOT EXISTS bipe (
  chave TEXT PRIMARY KEY, pedido_id INTEGER NOT NULL REFERENCES pedido(id), operador_id INTEGER NOT NULL REFERENCES operador(id),
  texto TEXT NOT NULL, tipo TEXT NOT NULL CHECK (tipo IN ('ok', 'a_mais', 'errado', 'invalido')), mensagem TEXT NOT NULL, em TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS bipe_pedido ON bipe (pedido_id);
CREATE TABLE IF NOT EXISTS evento (
  id INTEGER PRIMARY KEY, pedido_id INTEGER NOT NULL REFERENCES pedido(id), operador_id INTEGER REFERENCES operador(id),
  texto TEXT NOT NULL, em TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS evento_pedido ON evento (pedido_id);
`)
}

/** Dados fictícios. Só entra com o banco vazio. */
export function semear(db: Db, agora = new Date()) {
  if (db.get('SELECT 1 FROM operador LIMIT 1')) return
  db.tx(() => popular(db, agora))
}
