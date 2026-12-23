# Pulso67 — A notícia que conecta MS

Portal de notícias com **manchetes automáticas por RSS** (UOL e fontes do mundo), **matérias escritas por você no painel**, **formulário de denúncia** (anônima ou identificada), **página de contato** e **painel administrativo** onde chegam as denúncias e mensagens.

Sem dependências: só Node.js (versão **24 recomendada**; mínimo 22.13). Banco SQLite embutido no Node.

## Rodar no seu computador (VS Code)
1. Instale o Node 24 (nodejs.org). Abra a pasta `PULSO67` no VS Code.
2. No terminal: `npm run admin:create` (cria o seu usuário administrador; a senha não aparece na tela).
3. `npm start` e abra http://localhost:3000 (site) e http://localhost:3000/admin/ (painel).
4. As notícias aparecem em ~5 segundos (a primeira busca dos feeds é feita ao iniciar).

`npm test` roda os testes automáticos.

## Como o site funciona
- **Notícias:** a cada 5 minutos o servidor busca os feeds RSS cadastrados e guarda **só manchete, resumo curto, foto e o link** da matéria. Quem clica vai para o site de origem. O site público confere a cada 60 segundos se há novidades e mostra o aviso "↑ N novas notícias". Isso é atualização **automática em intervalos curtos**, não transmissão instantânea.
- **Página da notícia:** ao clicar numa manchete, a matéria abre dentro do Pulso67 (`/noticia/ID`) com título, foto e o resumo do RSS; no final há o botão **Continuar lendo no G1 MS / UOL**, que leva à matéria original. O texto completo não é copiado (o RSS só traz um resumo e a matéria pertence ao veículo).
- **Matérias próprias:** no painel, em **Matérias (escrever)**, você escreve título, subtítulo, editoria, foto de capa e texto. As publicadas aparecem em "Matérias do Pulso67" na página inicial e abrem em `/materia/ID-título`. No texto, deixe uma linha em branco entre parágrafos e comece a linha com `##` para fazer um intertítulo. Rascunhos só aparecem para a equipe.
- **Fotos enviadas:** ficam numa pasta `uploads` ao lado do banco de dados (fora do código), então não somem nos deploys. Pode trocar o local com `UPLOAD_DIR`.
- **Notícias do mundo:** o site traz fontes internacionais (BBC News Brasil, DW Brasil, Google Notícias Mundo e BBC World em inglês). No menu há as regiões **Brasil** e **Mundo**. Cada fonte tem uma região, que você escolhe em Painel → Fontes RSS. Em sites que já estavam no ar, as fontes do mundo são adicionadas sozinhas na próxima inicialização (uma única vez).
- **G1:** o G1 foi retirado das fontes. Em sites que já estavam no ar, as fontes do G1 são removidas sozinhas na próxima inicialização (uma única vez; as notícias delas saem junto).
- **Fontes:** no painel (**Fontes RSS**) você troca, adiciona ou desativa feeds. O endereço padrão é `https://rss.uol.com.br/feed/noticias.xml`. Se um deles mudar ou sair do ar, a fonte aparece com **Erro** e o motivo; basta editar o endereço.
- **Denúncias:** formulário na página inicial e em `/denuncia.html`. Cada envio recebe um protocolo (ex.: `D67-K7M2QX`) e aparece em **Painel > Denúncias**, com situação (nova, em análise, apurada, arquivada) e anotações internas. Se a pessoa marcar "anônima", nome e contato **não são gravados**. O IP não é guardado.
- **Contato:** formulário em `/contato.html` (cai em **Painel > Mensagens**) e botões de WhatsApp/e-mail que aparecem quando você preencher em **Configurações**.
- **Painel:** em `/admin/`. Não há botão para ele no site: só entra quem digitar o endereço. Perfis: **Administrador** (tudo) e **Editor** (denúncias, mensagens e notícias).
- **Google:** `robots.txt` e `sitemap.xml` são gerados sozinhos com o endereço do `BASE_URL`.

## Publicar na Hostinger (Aplicativo Web Node.js)
Crie **um único app** com este zip (o site e o painel ficam juntos):
- Versão do Node: **24.x** · Arquivo de entrada: `backend/server.js` · Comando de construção: nenhum.
- Variáveis de ambiente (não use `PORT`; a Hostinger define):

| Chave | Valor |
|---|---|
| `NODE_ENV` | `production` |
| `BASE_URL` | `https://seudominio.com.br` (sem `/` no final) |
| `TRUST_PROXY` | `true` |
| `TIMEZONE` | `America/Campo_Grande` |
| `DATABASE_PATH` | caminho **fora** da pasta do app, ex.: `/home/SEU_USUARIO/domains/seudominio.com.br/dados/pulso67.db` |
| `FIRST_ADMIN_NAME` / `FIRST_ADMIN_EMAIL` / `FIRST_ADMIN_PASSWORD` | seus dados (senha com 8+ caracteres, letra e número) |

- Depois do **primeiro login**, **apague** as três `FIRST_ADMIN_*` da hospedagem.
- O banco precisa ficar fora da pasta do app, senão um novo deploy pode apagar denúncias e usuários.
- Teste: `https://seudominio.com.br/api/health` deve mostrar `{"ok":true}`.

## Avisos importantes
- **Direitos autorais:** manchetes, resumos e fotos são dos veículos. O site mostra só trechos curtos, sempre com a fonte e o link para a matéria completa. Os termos de uso de cada RSS valem; para uso comercial (anúncios) confirme com cada veículo.
- **Denúncias:** o Pulso67 é um veículo de imprensa, não é polícia. O formulário informa 190/192/193/180/100 e diz que não substitui o boletim de ocorrência. Verifique o conteúdo antes de publicar qualquer coisa e tenha cuidado com acusações sem prova.
- **LGPD:** há uma `privacidade.html` modelo. Revise com um profissional e coloque o nome e o contato do responsável.
- **Não incluído:** anexos de fotos/vídeos nas denúncias, aviso por e-mail ao receber denúncia (você vê no painel), moderação automática de conteúdo.
- **Segurança:** senhas com scrypt, sessão HttpOnly, proteção CSRF, limite de envios por IP (6 denúncias a cada 10 min), campo-isca contra robôs. Faça backup do banco em **Painel > Backup e atividade**.
