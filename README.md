# Snow View

Mapa interativo de pistas de esqui com o perfil de inclinação de cada pista, desenhado sobre a carta oficial da swisstopo.

**Abrir o app:** https://rafitavares.github.io/snow-view/

Estações: **Flims Laax Falera**, **Flumserberg**, **Brunni-Alpthal**, **Hoch-Ybrig**, **Davos Klosters – Parsenn** **Davos – Jakobshorn** e, na Alemanha, **Wurmberg – Braunlage**. Escolha a estação no menu ao lado do nome Snow View.

## O que faz

- Três fundos da swisstopo para escolher: carta de inverno, carta nacional e foto aérea. Tem também uma camada opcional com as encostas acima de 30°.
- Pistas por cima do mapa, coloridas pela dificuldade (azul, vermelha, preta, amarela) ou pela inclinação de cada trecho de 20 m. O número de cada pista aparece no mapa.
- Toque numa pista para abrir:
  - classificação e preparação (groomed ou off-piste);
  - comprimento, desnível e altitudes;
  - inclinação média, máxima em 100 m e máxima em 50 m, em % e em graus;
  - perfil de descida colorido: passando o dedo no gráfico, o ponto correspondente aparece no mapa;
  - quanto da pista fica em cada faixa de inclinação;
  - avisos: trechos acima do limite da cor, rampas, planos, subidas e dicas para snowboard.
- **Subidas em preto:** qualquer trecho em que o terreno sobe pelo menos 1 m aparece em preto, com borda branca, no mapa e no perfil. O painel lista a altura e a posição de cada subida.
- **Filtros:** por cor (azul, vermelha, preta, amarela) e por inclinação máxima, que considera o trecho mais forte de 100 m da pista, não a cor. Assim uma azul com rampa forte também sai do mapa.
- **Melhores para snowboard:** cada pista recebe uma nota de 0 a 100 para descer tranquilo, com carving leve, switch e sem pegar muita velocidade. A nota vale:
  - média de inclinação entre 8 e 18%;
  - nenhum trecho forte (acima de 20–25% em 100 m);
  - sem subidas e com poucos trechos planos;
  - descida constante, com pouca variação entre trechos de 50 m;
  - pista preparada;
  - pista larga, quando o mapa informa a largura.

  O filtro mostra só as pistas com nota 70 ou mais, e há um Top 10 por estação. O painel de cada pista mostra a nota e os motivos.
- **Favoritas:** a pista marcada ganha borda dourada no mapa. Há uma lista das favoritas e um filtro "só favoritas". Tudo fica salvo no aparelho.
- **Mapa oficial:** o botão "Mapa oficial" abre o mapa de pistas publicado pela própria estação (campo `official` em `resorts.json`).
- **Teleféricos** desenhados no mapa, com o tipo de cada um. Os de arrasto aparecem tracejados.
- **Uso no celular:** pode ser instalado como app ("Adicionar à tela de início") e guarda os pedaços de mapa que você já viu, para usar com sinal fraco.

## De onde vêm os dados

| Dado | Fonte |
|---|---|
| Traçado das pistas e teleféricos | [OpenStreetMap](https://www.openstreetmap.org/copyright) (API 0.6) |
| Altitudes | swisstopo, modelo swissALTI3D (API de perfil `api3.geo.admin.ch`) |
| Mapas de fundo | swisstopo WMTS (Open Government Data, uso livre); fora da Suíça: OpenTopoMap, OpenStreetMap, Esri World Imagery |
| Altitudes fora da Suíça | EU-DEM 25 m via [Open Topo Data](https://www.opentopodata.org) |

Os dados de cada estação ficam prontos em `data/<estação>.json`. Quem monta esses arquivos é o GitHub Actions (`.github/workflows/build-data.yml`), que roda sozinho quando `resorts.json` muda e uma vez por mês, para pegar mudanças nas pistas. O app abre esses arquivos na hora. Se o arquivo de uma estação ainda não existir, o app busca os dados direto no navegador (leva 1 a 2 minutos) e guarda no aparelho.

**Limites:** a inclinação é medida ao longo da linha da pista no OpenStreetMap. Em pista desenhada como área, o app usa a linha central da área. Em pista larga, o caminho que você faz pode mudar a inclinação de um trecho curto em alguns pontos percentuais.

## Como acrescentar outra estação

Acrescente um objeto em `resorts.json`:

```json
{
  "id": "davos",
  "name": "Davos Klosters",
  "country": "CH",
  "bbox": [9.75, 46.75, 9.95, 46.88],
  "center": [46.80, 9.83],
  "zoom": 13
}
```

`bbox` é a área no mapa: oeste, sul, leste, norte, em graus. Fora da Suíça, use `"country"` com o código do país e `"dem": "eudem25m"`: as altitudes vêm do EU-DEM 25 m (Open Topo Data), e o fundo passa a ser OpenTopoMap, OpenStreetMap e foto aérea da Esri. Opcional: `view` ([[sul, oeste], [norte, leste]]) define o enquadramento inicial, quando a estação tem rotas longas nas pontas. Ela aparece no menu de estações; também dá para abrir direto com `?r=davos` no fim do endereço. As altitudes vêm da swisstopo, então isso funciona para estações na Suíça.

## Classificação das pistas (Suíça)

| Cor | Significado |
|---|---|
| Azul | Fácil. Até 25% de inclinação, com exceção de trechos curtos |
| Vermelha | Média. Até 40%, com exceção de trechos curtos |
| Preta | Difícil. Acima de 40% |
| Amarela | Rota freeride (Abfahrtsroute): marcada e protegida contra avalanches, mas não preparada |

## Estrutura

```
index.html          página
css/style.css       visual
js/app.js           mapa, painel, favoritos, busca
js/analysis.js      cálculo do perfil, classificação, textos
js/builder.js       busca de dados (OpenStreetMap + swisstopo) e cache no aparelho
resorts.json        lista de estações
sw.js               funcionamento offline
```
