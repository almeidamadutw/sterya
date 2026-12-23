'use client';

import { useState, type FormEvent } from 'react';
import type { DemoRole } from '@/lib/demo';

type Product = { id: number; name: string; balance: number };
type Order = { id: number; item: number; quantity: number; status: 'Pendente' | 'Aprovado' | 'Comprado' | 'Recebido' | 'Recusado' };
const products: Product[] = [
  { id: 1, name: 'Caixa reutilizável', balance: 3 },
  { id: 2, name: 'Rolo de etiquetas', balance: 6 },
];
const orders: Order[] = [
  { id: 1, item: 1, quantity: 3, status: 'Pendente' },
  { id: 2, item: 2, quantity: 2, status: 'Aprovado' },
];
type Props = { section: string; role: DemoRole; notify: (message: string) => void };

export function BetaSupply({ section, role, notify }: Props) {
  const [items, setItems] = useState(products);
  const [requests, setRequests] = useState(orders);
  if (role === 'laboratorio' || !['materials', 'orders'].includes(section)) return null;
  const manager = role === 'gestor';
  const adjust = (id: number, delta: number) =>
    setItems(current => current.map(item => item.id === id ? { ...item, balance: item.balance + delta } : item));

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const quantity = Number(form.get('quantity'));
    if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 9999) return;
    if (section === 'materials') {
      const name = String(form.get('name') ?? '').trim();
      if (!name) return;
      setItems([...items, { id: items.length + 1, name, balance: quantity }]);
      notify('Material criado no teste. Você já pode incluí-lo em um pedido.');
    } else {
      const item = Number(form.get('item'));
      if (!items.some(product => product.id === item)) return;
      setRequests([...requests, { id: requests.length + 1, item, quantity, status: 'Pendente' }]);
      notify('Pedido simulado. Use o perfil Gestão para aprovar ou recusar.');
    }
    event.currentTarget.reset();
  }

  function advance(order: Order, status: Order['status']) {
    if ((status === 'Aprovado' || status === 'Recusado') && !manager) return;
    if (status === 'Recebido') adjust(order.item, order.quantity);
    setRequests(current => current.map(row => row.id === order.id ? { ...row, status } : row));
    notify(status === 'Recebido' ? 'Saldo atualizado na aba Materiais.' : 'Pedido atualizado no teste.');
  }

  const catalog = section === 'materials';
  return <>
    <section className="panel">
      <div className="section-title"><div>
        <h2>{catalog ? 'Cadastrar material' : 'Criar pedido'}</h2>
        <p>{catalog ? 'Simule entradas e baixas de estoque.' : 'Ao confirmar o recebimento, confira o saldo em Materiais.'}</p>
      </div></div>
      <form key={section} className="demo-request-form" onSubmit={add}>
        <label className="field">Material
          {catalog ? <input name="name" required maxLength={80} placeholder="Nome de exemplo" /> :
            <select name="item">{items.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select>}
        </label>
        <label className="field">{catalog ? 'Saldo inicial' : 'Quantidade'}
          <input type="number" name="quantity" min={1} max={9999} required defaultValue={1} />
        </label>
        <button className="button primary">{catalog ? 'Cadastrar material' : 'Criar pedido'}</button>
      </form>
    </section>
    <section className="panel"><div className="table-scroll"><table>
      <thead><tr><th>Material</th><th>{catalog ? 'Saldo' : 'Quantidade'}</th>{!catalog && <th>Situação</th>}<th>Ações de teste</th></tr></thead>
      <tbody>{catalog ? items.map(item => <tr key={item.id}>
        <td>{item.name}</td><td>{item.balance}</td>
        <td><button className="table-action" onClick={() => adjust(item.id, 1)}>Entrada +1</button>{' '}
          <button className="table-action" disabled={!item.balance} onClick={() => adjust(item.id, -1)}>Baixa −1</button></td>
      </tr>) : requests.map(order => <tr key={order.id}>
        <td>{items.find(item => item.id === order.item)?.name}</td><td>{order.quantity}</td><td>{order.status}</td>
        <td>
          {order.status === 'Pendente' && (manager ? <>
            <button className="table-action" onClick={() => advance(order, 'Aprovado')}>Aprovar</button>{' '}
            <button className="table-action" onClick={() => advance(order, 'Recusado')}>Recusar</button>
          </> : 'Aguardando gestão')}
          {order.status === 'Aprovado' && <button className="table-action" onClick={() => advance(order, 'Comprado')}>Registrar compra</button>}
          {order.status === 'Comprado' && <button className="table-action" onClick={() => advance(order, 'Recebido')}>Confirmar recebimento</button>}
          {['Recusado', 'Recebido'].includes(order.status) && 'Concluído'}
        </td>
      </tr>)}</tbody>
    </table></div></section>
  </>;
}
