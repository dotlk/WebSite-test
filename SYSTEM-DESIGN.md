# Sistema de divulgação e agendamento

**Status:** proposta para descoberta e revisão; arquitetura e tecnologias ainda não aprovadas para implementação.

## Objetivo

Criar um site público de apresentação e agendamento para uma profissional autônoma de cabelo e manicure, com um painel privado para gerenciar serviços, horários e pedidos. Clientes não precisam criar conta. A solução deve evitar a manutenção de um servidor próprio.

O sistema pode reduzir o atrito para conhecer serviços, consultar horários e organizar atendimentos. Ele não gera novos clientes sozinho: divulgação por indicação, WhatsApp, Instagram ou presença local no Google continua necessária.

## Visão geral

```mermaid
flowchart LR
    C[Cliente no celular] --> W[Site público]
    A[Profissional no celular ou computador] --> P[Painel administrativo]
    W --> API[API no Cloudflare Worker]
    P --> API
    API --> DB[(Cloudflare D1)]
    W -. link para avisar ou conversar .-> WA[WhatsApp da profissional]
    P -. confirmação e resposta manual .-> WA
```

O painel e o site usam a mesma API. A API entrega dados públicos de serviços e horários disponíveis às clientes. Os dados dos agendamentos e as ações administrativas ficam protegidos.

## Módulos e responsabilidades

### Site público

- Apresenta os serviços, preços ou faixas de preço e durações.
- Informa a região atendida e como conversar com a profissional.
- Mostra horários disponíveis e permite enviar uma solicitação sem criar conta.
- Pode ter uma pequena galeria de trabalhos, se houver fotos autorizadas.

### Painel administrativo

- Cadastra, edita, publica ou oculta serviços.
- Configura dias e horários de atendimento e bloqueia datas ou períodos.
- Mostra pedidos e compromissos, com ações para confirmar, recusar ou cancelar.
- Prioriza uso em celular.

### API e regras de agendamento

- Valida cada pedido no servidor: serviço ativo, horário de atendimento, bloqueios e conflito com outro horário.
- Protege todas as ações administrativas com autenticação.
- Não permite que a página pública consulte nomes, telefones ou compromissos de outras clientes.

### Banco de dados

- Guarda serviços, horários, exceções de calendário e agendamentos.
- Não guarda senha em texto aberto.
- Não guarda dados de pagamento, histórico detalhado de clientes ou informações desnecessárias para o agendamento.

## Tecnologia e hospedagem propostas

**Proposta:** Cloudflare Workers para servir o site e executar a API; Cloudflare D1 para persistir os dados; TypeScript e React com Vite para a interface.

Isso roda como funções sob demanda na infraestrutura da Cloudflare, sem uma máquina ou servidor próprio para manter. A plataforma oferece hospedagem de arquivos estáticos e funções no mesmo ambiente.

D1 tem uma cota gratuita, mas há limites. A documentação consultada informa 500 MB por banco no plano gratuito e períodos menores de recuperação pontual que nos planos pagos; operações podem falhar ao exceder certas cotas. O plano gratuito serve como hipótese para volume pequeno, mas não equivale a hospedagem sem limites ou garantia de disponibilidade.

**Não incluir armazenamento de arquivos no começo.** Uma galeria pequena pode ser preparada antes do lançamento. Se depois a profissional precisar trocar fotos pelo painel, avaliar armazenamento de arquivos como R2 em uma decisão posterior.

Cloudflare e React/Vite são escolhas propostas. Nenhuma dependência foi adicionada e a proposta precisa de aprovação explícita antes da implementação.

Referências oficiais consultadas em 30/11/2026:

- [Workers static assets](https://developers.cloudflare.com/workers/static-assets/)
- [Cloudflare Pages Functions](https://developers.cloudflare.com/pages/functions/)
- [Limites de D1](https://developers.cloudflare.com/d1/platform/limits/)
- [Preços do Workers](https://developers.cloudflare.com/workers/platform/pricing/)

## Dados principais

| Entidade | Informações previstas |
| --- | --- |
| Perfil do negócio | Nome, WhatsApp, região divulgada e fuso horário |
| Serviço | Nome, descrição curta, preço ou indicação de preço variável, duração e estado ativo/inativo |
| Horário semanal | Dia e intervalos de atendimento |
| Exceção de calendário | Dia fechado, horário especial ou período bloqueado |
| Agendamento | Serviço, nome e telefone da cliente, horário e estado |

Hipótese inicial: um serviço por solicitação e uma agenda para uma única profissional. Se as clientes costumam combinar vários serviços numa visita, rever essa regra antes de construir o cálculo dos horários.

## Fluxo de agendamento

1. A cliente escolhe um serviço e consulta as opções de horário.
2. Informa nome e telefone/WhatsApp e envia o pedido.
3. O servidor verifica novamente se o horário continua livre e registra o pedido como **aguardando confirmação**.
4. A página informa claramente que o horário ainda não está confirmado.
5. A profissional abre o painel, confirma ou recusa e responde à cliente pelo WhatsApp.

A disponibilidade será validada novamente no servidor ao salvar para evitar conflito entre pedidos simultâneos. Um pedido pendente também precisa de uma regra de expiração: se ficar sem resposta, por quanto tempo deve bloquear o horário? Definir com a profissional.

### Avisos pelo WhatsApp

Proposta inicial sem API de mensagens: após solicitar o horário, a cliente vê um botão para avisar a profissional pelo WhatsApp com uma mensagem pronta. A cliente ainda precisa tocar em **Enviar**. A profissional confirma ou recusa pelo painel e responde manualmente.

Esse fluxo evita depender de envio automático de mensagens, mas acrescenta um passo e não garante que a cliente o conclua. Se esse passo não funcionar bem na prática, avaliar outra forma de notificação depois.

## Segurança e privacidade

- Não publicar o endereço exato da casa sem decisão expressa da profissional. Pode-se divulgar apenas bairro ou região e enviar instruções depois de confirmar o atendimento.
- A agenda pública mostra horários livres, sem revelar compromissos, nomes ou telefones.
- Não haverá cadastro de clientes; somente a profissional terá acesso administrativo.
- O formulário pede apenas o necessário para marcar: serviço, horário, nome e telefone.
- Fotos de clientes só entram na galeria com autorização.
- Autenticação administrativa, limitação de tentativas de acesso e armazenamento seguro da sessão são requisitos de implementação.
- Definir política de retenção e descarte de agendamentos antigos.

A ANPD recomenda limitar a coleta aos dados necessários e proteger o acesso a eles. Referência: [Guia de segurança da ANPD para agentes de tratamento de pequeno porte](https://www.gov.br/anpd/pt-br/centrais-de-conteudo/materiais-educativos-e-publicacoes/processo-guia-orientativo-sobre-seguranca-da-informacao-para-agentes-de-tratamento-de-pequeno-porte.pdf).

## Escopo inicial

### Incluir

- Página de apresentação.
- Lista de serviços editável no painel.
- Configuração de horários e bloqueios.
- Solicitação de horário sem conta.
- Visualização e gestão de pedidos.
- Contato e confirmação manual pelo WhatsApp.

### Deixar para depois

- Contas para clientes.
- Pagamentos.
- Lembretes automáticos.
- Programa de fidelidade.
- Histórico de consumo ou CRM.
- Integração com APIs do Instagram, Google ou WhatsApp.
- Gestão de fotos pelo painel.

## Questões a confirmar com a profissional

- Como marca atendimentos hoje e onde se perdem informações?
- Quanto variam as durações? Aceita encaixes? Precisa de intervalo entre serviços?
- Como lida com atrasos, cancelamentos e faltas?
- Em quais dias e horários atende? Há períodos de bloqueio recorrentes?
- As clientes combinam mais de um serviço por visita?
- Quais informações precisam saber antes de pedir horário: preço, duração, preparação, formas de pagamento?
- Como as clientes chegam até ela e quais canais trazem as clientes que retornam?
- Qual região quer divulgar? Quer compartilhar o endereço exato somente após confirmar o horário?
- Usaria o painel no celular? Prefere confirmar cada pedido pelo WhatsApp?
- Por quanto tempo um pedido não respondido deve bloquear um horário?
- Há fotos de trabalhos que possam ser publicadas com autorização?
- Com que frequência precisa consultar agendamentos antigos e por quanto tempo devem ser mantidos?

## Decisões pendentes

1. Aprovar ou alterar a direção Cloudflare Workers + D1 + TypeScript/React/Vite.
2. Confirmar se clientes solicitam horários para confirmação manual ou se a agenda pode confirmar automaticamente.
3. Definir prazo de expiração de pedidos pendentes.
4. Confirmar agendamento de um ou vários serviços na mesma visita.
5. Definir o nível de divulgação da localização e se haverá galeria inicial.
6. Definir política de retenção dos dados de agendamento.

Nenhuma implementação deve começar até a aprovação explícita da arquitetura e a confirmação dos requisitos de operação com a profissional.
