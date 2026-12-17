// Ajuste as listas conforme a empresa.
module.exports = {
  filiais: ['Marília', 'São Paulo'],
  setores: ['Administrativo', 'Comercial', 'Compras', 'Financeiro', 'Logística',
            'Produção', 'Qualidade', 'RH', 'TI', 'Controladoria' ,'Contabilidade', 'Outro'],
  categorias: ['Computador / Hardware', 'Sistemas / Software', 'Internet / Rede', 'E-mail',
               'Impressora', 'Telefonia / Ramal', 'Acessos e senhas', 'Sankhya', 'Outros'],
  status: ['ABERTO', 'EM_ANDAMENTO', 'AGUARDANDO', 'RESOLVIDO', 'CANCELADO'],
  perfis: ['COLABORADOR', 'ADMIN'],
  // Chamados da categoria "Sankhya" exigem estas escolhas (validadas também no servidor).
  sankhya: {
    tipos: ['Portal', 'Permissão de tela', 'Acesso a empresa'],
    portais: ['Vendas', 'Compras', 'Movimentação Interna'],
    problemas: ['Exclusão Pedido ou Nota', 'Alteração de Pedido', 'Erro ao Gerar pedido ou Nota'],
    problemasExtra: { 'Movimentação Interna': ['Erro ao Enviar ao WMS'] },
    modulos: ['Benefícios', 'COPE', 'Comercial', 'Comex', 'Configurações', 'Contabilidade', 'Contabilização',
              'Contratos e Serviços', 'CorpClub', 'Cotação', 'Financeiro', 'Gestão Estratégica', 'Gestão de Fretes',
              'Imobilizado', 'Indicadores', 'Inventário', 'Livros Fiscais', 'Manutenção', 'Metas e Orçamentos',
              'Pessoal', 'Pessoal+', 'Produção', 'Sankhya Place', 'Snk Tax', 'Snk Tax - Importação',
              'Soluções Flex', 'WMS'],
    especiais: ['Impressão', 'Alterar', 'Excluir'],
    empresas: [
      ['601', 'BRASCOFFEE COMERCIO DE MAQ DE CAFE'], ['280', 'INTERAGRO HOLDING PARTICIPACOES'],
      ['301', 'INTERCOFFEE ARMAZENS GERAIS LTDA'], ['202', 'FAZENDA MONTE BELO'],
      ['201', 'INTERCOFFEE COM E AGRO PASTORIL LT'], ['106', 'INTERCOFFEE COM E INDUSTRIA LTDA'],
      ['104', 'INTERCOFFEE COM E INDUSTRIA LTDA'], ['108', 'INTERCOFFEE COM E INDUSTRIA LTDA'],
      ['404', 'INTERCOFFEE COMISSARIA E EXP'], ['411', 'INTERCOFFEE COMISSARIA E EXP'],
      ['402', 'INTERCOFFEE COMISSARIA E EXP'], ['401', 'INTERCOFFEE COMISSARIA E EXP'],
      ['180', 'INTERCOM HOLDING PARTICIPACOES'],
      ['999', 'CONSOLIDADA 9, 10, 11 E 12 (12 MATRIZ)'], ['777', 'CONSOLIDADA 6, 7 E 8'],
      ['444', 'CONSOLIDADA 4 E 5 (5 MATRIZ)'],
    ],
  },
};
