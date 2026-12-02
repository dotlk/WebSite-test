# Site público e painel administrativo

**Status:** arquitetura local implementada para desenvolvimento. A autenticação ainda está fora do escopo desta etapa.

## Objetivo atual

Manter o site público e permitir editar localmente:

- Seções de serviços e serviços associados, com nome, descrição, duração e preço opcionais.
- Fotos do carrossel.
- Fotos de trabalhos e exposições.

O painel ainda não tem login. O servidor escuta somente em `127.0.0.1`, então esta versão é para uso no próprio computador durante o desenvolvimento. Não a publique na internet antes de adicionar autenticação e revisar a segurança.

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
│   │   └── admin.js         # Interações do painel
│   └── js/
│       ├── site-content.js  # Busca e desenha os dados públicos
│       ├── services.js      # Filtro de serviços
│       ├── carousel.js      # Controles do carrossel
│       └── geometric-background.js
├── src/                     # Código executado no servidor Node
│   ├── server.js            # Rotas HTTP, API e arquivos públicos
│   └── database.js          # Acesso ao SQLite e aos uploads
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

O painel mostra miniaturas nas duas galerias e oferece ações para editar legendas, remover imagens e movê-las para cima ou para baixo. As mesmas ações de ordenação existem para seções e serviços. A ordem é salva na coluna `position` do SQLite, junto com os dados de cada item; novos registros entram no fim da lista correspondente. A API valida que uma reorganização contenha exatamente os itens daquela lista, evitando perder ou duplicar itens por um envio incompleto.

Se existir um `data/order.json` criado pela versão anterior, o servidor o importa para as colunas do SQLite na próxima inicialização e remove o arquivo após concluir a migração.

Ao remover uma seção, seus serviços são removidos pelo vínculo em cascata. Ao remover uma imagem, o registro e o arquivo correspondente são apagados.

## Executar localmente

Requisito: Node.js 22.5 ou superior.

```sh
npm start
```

Abra `http://localhost:3000` para o site e `http://localhost:3000/admin/` para o painel. Encerre o servidor com `Ctrl+C`. Os dados ficam nas pastas `data/` e `uploads/`, ignoradas pelo Git.

O servidor pode ser configurado pela variável `PORT`; continua limitado ao loopback da máquina local.

## Segurança e limites desta etapa

- Não existe autenticação ou autorização administrativa ainda, conforme o escopo atual.
- A API não deve ser exposta fora do computador até a implementação do acesso.
- Uploads aceitam JPG, PNG, GIF e WEBP com limite de 8 MB por arquivo. Legendas podem ser alteradas depois do envio.
- Senhas, dados de clientes, agenda e pagamentos não fazem parte deste sistema.
- Faça cópia das pastas `data/` e `uploads/` para preservar conteúdo local; ambas não são versionadas.

## Próxima etapa

Quando o painel e o fluxo de edição estiverem definidos, adicionar autenticação antes de disponibilizar acesso remoto. Decidir hospedagem e persistência em produção separadamente; esta implementação local não pressupõe Vercel, Altare, Hostinger ou outro provedor.
