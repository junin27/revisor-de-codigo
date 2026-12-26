# revisor-de-codigo

Mod do Claude Code que mostra num painel ao lado do chat tudo o que o Claude altera e permite aceitar ou recusar cada bloco, cada arquivo ou tudo de uma vez, desfazer a última ação, comentar um trecho para o Claude mudar, analisar as mudanças com a IA, perguntar sobre o código e abrir o arquivo na IDE. O comando `/revisor` abre o painel; cada chat começa com ele desativado.

## Instalar

No terminal:

    claude plugin install revisor-de-codigo --marketplace junin27/revisor-de-codigo

No app do Claude: **+** ao lado da caixa de mensagem, **Plugins**, **Add marketplace** com `junin27/revisor-de-codigo` e depois **Add plugin**.

Depois abra uma sessão nova na aba Code, ou digite `/reload-plugins`, e digite `/revisor`.

## Atualizar

O botão **VERIFICAR ATUALIZAÇÃO** fica no painel. Quando sai uma versão nova, ele muda para **ATUALIZAÇÃO DISPONÍVEL**; ao clicar, o painel mostra o que mudou e o botão **ATUALIZAR AGORA**. Com o painel aberto, a consulta acontece sozinha cerca de uma vez por hora: baixa um arquivo público deste repositório e não envia nada do seu projeto. Nada é instalado sem você clicar.

Pelo terminal:

    claude plugin marketplace update junin27
    claude plugin update revisor-de-codigo@junin27

## Remover

    claude plugin uninstall revisor-de-codigo@junin27

## Dados

Originais e pendências ficam em `%USERPROFILE%\.revisor-de-codigo`, sem criptografia, uma pasta por projeto. Remover o mod não apaga essa pasta. Apagá-la descarta as pendências: os arquivos do projeto ficam como estão, mas não dá mais para recusar.

As mudanças de terminal são detectadas por um índice git separado, dentro dessa mesma pasta. O git do projeto não é usado.

## Ativar

O revisor vem desativado em cada chat. `/revisor` abre a tela inicial, com dois interruptores, os dois desativados:

- **Revisar as mudanças do Claude:** desativado, o mod não registra nada, não roda git e não abre sozinho. O que o Claude mudar nesse tempo não dá para recusar. Se ele mexer num arquivo que já estava pendente, o painel avisa conflito.
- **Ver ao vivo na IDE:** só funciona com a revisão ativada. Ao ligar, o painel lista as IDEs deste computador para você escolher. **ADICIONAR OUTRA IDE** aponta o programa de uma que não apareceu. **TROCAR IDE** muda depois; a IDE escolhida vale para todos os chats.

A escolha vale só para aquele chat e continua ao reabri-lo. **VOLTAR À TELA INICIAL**, no topo da revisão, volta para lá. As pendências são do projeto: desativar não as apaga, e dá para vê-las e decidir com o chat desativado.

## Usar

- **✓ e ✕ no canto direito de cada bloco** aceitam ou recusam só aquela mudança. Aceitar não mexe no arquivo; recusar devolve só aquele pedaço ao original. Aparecem quando o arquivo tem dois blocos ou mais. Mudanças separadas por uma única linha igual contam como um bloco só, e se a codificação do arquivo mudou só dá para decidir o arquivo inteiro.
- **Trecho:** clique numa linha do diff ou arraste sobre várias. Shift + clique estende a escolha.
- **COMENTAR** põe o comentário no campo do chat, sem enviar.
- **PERGUNTAR À IA** manda o arquivo, o diff e a pergunta para o modelo da sessão, pela conexão do próprio Claude Code. Consome o seu plano e não altera nada. Dá para continuar perguntando na própria resposta: a conversa anterior vai junto. Arquivos longos vão cortados em 60 mil caracteres.
- **ANALISAR** pede ao modelo da sessão uma revisão só das mudanças pendentes: bugs, falhas de segurança, código duplicado e casos não tratados, cada um com gravidade, arquivo, linha e sugestão. Vai sem ferramentas, então não altera nada, e pela conexão do próprio Claude Code, usando o seu plano. São enviados os diffs e, se couberem, os arquivos modificados inteiros (240 mil caracteres no total); o painel diz o que ficou de fora. A IA não vê o resto do projeto e pode errar. O resultado some ao fechar a sessão.
- **AMPLIAR** abre uma janela maximizada com as mesmas funções do painel: aceitar, recusar, blocos, desfazer, comentar, perguntar, analisar e ver na IDE. Só a tela inicial fica de fora. Usa o Edge, Chrome, Brave ou Vivaldi instalado, sem abas e com um perfil separado do seu. Para receber os cliques, o mod mantém um pequeno servidor que só atende este computador (127.0.0.1), com um código secreto no endereço; ele fecha com a sessão ou após dez minutos sem janela aberta. O que ela mostra fica gravado na pasta de dados descrita acima. Só no Windows.
- **Ao vivo na IDE:** nas baseadas no VS Code (Cursor, Windsurf, Kiro, Trae, Antigravity, VSCodium e outras), quando o Claude termina de escrever um arquivo, uma aba mostra o código sendo digitado e depois dá lugar ao arquivo real. É uma reprodução, porque o Claude Code não deixa um mod ver o código antes de pronto. Vale para edições e comandos de terminal (até 8 arquivos por comando); binários e arquivos acima de 300 mil caracteres não são animados. Se você estiver usando o editor, a aba abre ao lado. Clique em "Claude ao vivo" na barra de baixo para pular. A revisão abre na coluna ao lado, com as mesmas funções da janela ampliada; se você a fechar, ela volta por "Revisão do Claude" na barra de baixo. Com o chat fechado, ela avisa e não executa nada. Precisa da extensão "Claude ao vivo", que vai junto com o plugin e é instalada na IDE escolhida quando você liga esta função. As outras (JetBrains, Visual Studio, Android Studio, Sublime Text, Zed, Notepad++ ou a que você adicionar) não aceitam essa extensão: nelas, cada arquivo que o Claude muda só abre, na linha da mudança quando a IDE permite, e a janela dela pode vir para a frente. A revisão fica no painel.
- **VER NA IDE** abre o arquivo na linha da mudança, na IDE escolhida para o ao vivo, se ele estiver ligado, ou na que já estiver aberta (de preferência a que tem o projeto). Só no Windows.
- **DESFAZER** volta apenas a última ação, mesmo depois de reabrir o app.

### Extensão da IDE

O código fica em `vscode-ao-vivo` e a versão pronta em `revisor-de-codigo/extensao`. Para gerar de novo, na pasta `vscode-ao-vivo` (o número da versão também está em `hooks/aovivo.ts`):

    npx @vscode/vsce package --skip-license --allow-star-activation -o ../revisor-de-codigo/extensao/claude-ao-vivo-0.3.0.vsix

Para tirar do VS Code (nas outras, troque `code` pelo comando dela):

    code --uninstall-extension meus-mods.claude-ao-vivo

O mod e a extensão conversam por arquivos na pasta de dados; nada sai do computador.

## O que não aparece

- Mudanças de terminal em arquivos do `.gitignore`, em `node_modules`, `.venv`, `venv` e `__pycache__`, fora da pasta do projeto ou em repositórios git aninhados.
- O que um comando em segundo plano gravar depois de liberar o chat.
- Rascunhos e memória do próprio Claude (`.claude` fora do projeto e a pasta temporária dele).

## Publicar uma versão

1. Aumente `version` em `.claude-plugin/plugin.json`.
2. Ponha a mesma versão no começo de `novidades.json`, com o que mudou. É esse texto que as pessoas veem no painel.
3. Rode os testes e faça o push para `main`.

Um push sem versão nova não avisa ninguém.

## Testes

    node --test testes/diff.mjs testes/disco.mjs testes/blocos.mjs testes/analise.mjs testes/aovivo.mjs testes/configuracao.mjs testes/ide.mjs testes/ides.mjs testes/janela.mjs testes/ponte.mjs testes/atualizacao.mjs ../vscode-ao-vivo/teste/animacao.mjs ../vscode-ao-vivo/teste/escolha.mjs
    node testes/navegador.mjs
    node ../vscode-ao-vivo/teste/vscode.mjs
    claude plugin test .
