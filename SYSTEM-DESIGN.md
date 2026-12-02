# Site público e painel administrativo

**Status:** site, painel local e autenticação por senha implementados para desenvolvimento. A hospedagem pública ainda será escolhida.

## Objetivo atual

Manter o site público e permitir editar localmente:

- Seções de serviços e serviços associados, com nome, descrição, duração e preço opcionais.
- Fotos do carrossel.
- Fotos de trabalhos e exposições.

O servidor escuta somente em `127.0.0.1`, então esta versão é para uso no próprio computador durante o desenvolvimento. O painel já exige senha localmente; a hospedagem e sua configuração segura ainda precisam ser definidas antes do acesso remoto.

## Arquitetura

```mermaid
flowchart LR
    B[Navegador] -->|páginas e arquivos| NODE[Servidor local Node.js]
    B -->|API HTTP no mesmo domínio| NODE
    NODE --> DB[(SQLite em data/site.sqlite)]
    NODE --> IMG[(Arquivos locais em uploads/)]
```

Um único processo Node serve as páginas HTML, CSS e JavaScript e atende a API. Usar a mesma origem simplifica o desenvolvimento e evita configuração de CORS. O navegador nunca acessa SQLite diretamente.

### Pastas e arquivos

Sim, os arquivos podem e devem ficar em pastas por responsabilidade. A estrutura atual fica assim:

```text
portfolio/
├── public/                  # Tudo que o navegador carrega
│   ├── index.html           # Site público
│   ├── styles.css           # Estilos compartilhados
│   ├── admin/
│   │   ├── index.html       # Painel administrativo (/admin/)
│   │   ├── admin.css        # Estilos do painel
│   │   ├── admin.js         # Interações do painel
│   │   ├── login.html       # Tela de entrada do painel
│   │   └── login.js         # Envio da senha e redirecionamento
│   └── js/
│       ├── site-content.js  # Busca e desenha os dados públicos
│       ├── services.js      # Filtro de serviços
│       ├── carousel.js      # Controles do carrossel
│       └── geometric-background.js
├── src/                     # Código executado no servidor Node
│   ├── server.js            # Rotas HTTP, API e arquivos públicos
│   └── database.js          # Acesso ao SQLite e aos uploads
├── scripts/
│   └── setup-admin.js       # Configura a senha local sem dependências externas
├── .env                     # Hash da senha e segredo de sessão; ignorado pelo Git
├── data/                    # Criada localmente; SQLite, ignorado pelo Git
├── uploads/                 # Criada localmente; fotos, ignoradas pelo Git
├── package.json             # Comando para iniciar o servidor
├── .gitignore
└── SYSTEM-DESIGN.md
```

`public/` fica separado porque seus arquivos são enviados ao navegador. `src/` contém o código do servidor, que não deve ser servido como conteúdo público. `data/` e `uploads/` guardam o conteúdo criado pelo painel e não entram no Git. Os arquivos de configuração e documentação permanecem na raiz.

### Responsabilidades dos arquivos

- `src/server.js`: servidor HTTP local, rotas da API, validação de requisições, upload e entrega de imagens e arquivos estáticos permitidos.
- `src/database.js`: inicializa o SQLite e concentra as consultas de categorias, serviços e imagens.
- `public/admin/`: interface administrativa para CRUD das seções/serviços e adicionar/remover imagens.
- `public/index.html` e `public/js/`: carregam conteúdo da API e atualizam a página pública.
- `data/site.sqlite`: conteúdo e ordem das seções, serviços e imagens.
- `uploads/`: imagens enviadas pelo painel, criadas e servidas pelo Node.

No painel, as seções de serviço são navegadas por abas horizontais. A página pública também usa abas para navegar entre as seções e mostrar somente os serviços da seção ativa. Abas, serviços e fotos podem ser reordenados por arrastar e soltar; também há suporte a `Alt` + setas pelo teclado. Selecionar ou arrastar fotos para a área de upload inicia o envio imediatamente. Legendas curtas, com até 50 caracteres, são editadas em um campo abaixo de cada foto e salvas ao sair do campo; sem legenda, a foto continua sem texto visível. Descrições de serviços são limitadas a 300 caracteres. As galerias públicas exibem somente as imagens. Duração é informada em minutos inteiros e preço em reais com até duas casas decimais; a API também valida os valores.

O servidor usa APIs nativas do Node, incluindo `node:sqlite`; não há pacotes externos instalados. O SQLite integrado está marcado como experimental na versão Node 22 usada durante a preparação.

## Modelo de dados

| Tabela | Conteúdo |
| --- | --- |
| `categories` | Nome e posição das seções de serviços |
| `services` | Seção, nome, descrição, duração, preço e posição |
| `images` | Área (`carousel` ou `portfolio`), nome do arquivo, legenda e posição |
| `agenda_settings` | Estado geral aberto/fechado e horário normal de trabalho |
| `agenda_hours` | Intervalos de atendimento reserváveis por data |
| `appointments` | Agendamentos, origem (site/manual), cliente, serviço e situação |

O painel mostra miniaturas nas duas galerias e oferece ações para editar legendas, remover imagens e movê-las para cima ou para baixo. As mesmas ações de ordenação existem para seções e serviços. A ordem é salva na coluna `position` do SQLite, junto com os dados de cada item; novos registros entram no fim da lista correspondente. A API valida que uma reorganização contenha exatamente os itens daquela lista, evitando perder ou duplicar itens por um envio incompleto.

Se existir um `data/order.json` criado pela versão anterior, o servidor o importa para as colunas do SQLite na próxima inicialização e remove o arquivo após concluir a migração.

Ao remover uma seção, seus serviços são removidos pelo vínculo em cascata. Ao remover uma imagem, o registro e o arquivo correspondente são apagados.

## Executar localmente

Requisito: Node.js 22.5 ou superior.

```sh
npm run setup:admin
npm start
```

Na primeira execução, `setup:admin` pede para criar e confirmar a senha e grava apenas o hash, salt e segredo de sessão em `.env`, que não entra no Git. Para trocar a senha local, pare o servidor, remova `.env` e execute a configuração novamente. Depois abra `http://localhost:3000` para o site e `http://localhost:3000/admin/` para entrar no painel. Encerre o servidor com `Ctrl+C`. Os dados ficam nas pastas `data/` e `uploads/`, ignoradas pelo Git.

O servidor pode ser configurado pela variável `PORT`; continua limitado ao loopback da máquina local.

## Segurança e limites desta etapa

- O painel usa uma senha compartilhada, sem conta, e-mail ou cadastro. A senha é verificada com `scrypt` e nunca é enviada ao JavaScript do navegador.
- A sessão dura 24 horas e usa um cookie `HttpOnly`, `SameSite=Strict` e `Secure` em produção. O botão “Sair” encerra a sessão antes do prazo.
- O painel em `/admin/` e todas as rotas da API que alteram conteúdo exigem uma sessão válida. A leitura pública de `/api/content` continua aberta para o site.
- Cinco tentativas incorretas bloqueiam novos logins daquele endereço por 15 minutos. A página do painel não tem link no site público; o login continua obrigatório mesmo que alguém descubra a URL.
- `.env` contém segredos locais e é ignorado pelo Git. Na hospedagem, os mesmos valores devem ser configurados como variáveis secretas do servidor; o site deve usar HTTPS.
- O servidor continua limitado ao loopback local nesta etapa; a hospedagem pública ainda não está configurada.
- Uploads aceitam JPG, PNG, GIF e WEBP com limite de 8 MB por arquivo. Legendas podem ser alteradas depois do envio.
- A agenda administrativa aparece acima dos serviços: navega entre datas de até dois meses atrás e os dois próximos meses, destaca o dia atual e abre as configurações ao clicar numa data. Em dias anteriores ao atual, o calendário mostra apenas os agendamentos; ao abrir uma data passada, a administradora consulta os detalhes sem poder alterar horários ou agendamentos. A faixa de trabalho é sempre aplicada aos intervalos liberados em cada dia; ao alterar a faixa, o servidor rejeita mudanças que excluam intervalos já abertos. Os dois horários podem ser apagados quando não há intervalos abertos, e os dias ficam apagados até uma faixa válida ser definida. A opção “Abrir agenda” permite criar vários intervalos por dia. Na opção “Agendar”, a administradora registra o nome da cliente, escolhe um período livre e pode selecionar serviços existentes por seção para documentar o atendimento; esses serviços não alteram a duração escolhida. O servidor só salva agendamentos manuais dentro de um intervalo aberto e sem sobreposição com outro agendamento. Arrastar um dia com horários para uma data futura copia esses intervalos aos dias no caminho; o servidor pula cada intervalo que coincida com um agendamento ou outro horário aberto. O botão vermelho de menos remove os horários livres de um dia; arrastá-lo para trás limpa os horários livres na sequência, sem alterar agendamentos. No calendário, intervalos abertos aparecem em verde, agendamentos manuais em roxo e reservas do site em azul.
- A agenda e os dados de clientes ficam apenas no SQLite local nesta etapa. O botão público “Agendar” mostra horários livres e ocupados no calendário, recebe nome, telefone e serviços, e permite reservar até um mês à frente; a consulta pública da agenda expõe somente datas e intervalos, sem dados de outras clientes. As confirmações automáticas por WhatsApp ainda não estão conectadas.
- Faça cópia das pastas `data/` e `uploads/` para preservar conteúdo local; ambas não são versionadas.

## Próxima etapa

Decidir hospedagem e persistência em produção separadamente; esta implementação local não pressupõe Vercel, Altare, Hostinger ou outro provedor. Na hospedagem, configurar os três segredos de autenticação como variáveis privadas e usar HTTPS.
