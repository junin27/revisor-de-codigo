# revisor-de-codigo

Plugin do Claude Code que mostra, num painel ao lado do chat, tudo o que o Claude altera no seu código. Você vê o diff e aceita ou recusa cada bloco, cada arquivo ou tudo de uma vez.

- Desfazer a última ação, e aviso de conflito se você editou o arquivo depois do Claude.
- Comentar um trecho, perguntar à IA sobre ele ou pedir uma análise das mudanças.
- Tela ampliada e revisão dentro da IDE que você escolher (VS Code, Cursor, Windsurf, Kiro e outras baseadas nele), com o código aparecendo como se fosse digitado ao vivo. WebStorm, PyCharm, Visual Studio e outras abrem o arquivo que mudou.
- Aviso de versão nova no próprio painel.

Feito para a aba Code do Claude Desktop no Windows. O painel usa eventos comuns do Claude Code, mas a tela ampliada, o ao vivo na IDE e o VER NA IDE só funcionam no Windows.

## Instalar

No terminal:

    claude plugin install revisor-de-codigo --marketplace junin27/revisor-de-codigo

No app do Claude: **+** ao lado da caixa de mensagem, **Plugins**, **Add marketplace** com `junin27/revisor-de-codigo` e depois **Add plugin**.

Abra uma sessão nova na aba Code e digite `/revisor`. Ele começa desativado em cada chat.

O [guia completo](revisor-de-codigo/README.md) explica cada função, onde os dados ficam e o que não aparece no painel.

## Licença

[MIT](LICENSE)
