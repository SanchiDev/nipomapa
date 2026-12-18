/**
 * Material de los «datos reales» de Carto-chan al abrir un sitio (src/lib/carto-facts.ts):
 * cómo se nombra cada subcategoría en una frase y un pequeño diccionario de palabras
 * japonesas que aparecen en nombres de locales. Todo comprobable: nada de datos
 * inventados sobre el local; el resto (recuentos, distancias) se calcula con el mapa.
 */

/** Cómo se nombra un sitio de esta subcategoría dentro de una frase. */
export interface CategoryNoun {
  /** Singular: «izakaya», «sitio de ramen». */
  sg: string;
  /** Plural: «izakayas», «sitios de ramen». */
  pl: string;
  /** Género gramatical (artículos y «único/única»). */
  g: 'm' | 'f';
}

export const CATEGORY_NOUNS: Record<string, CategoryNoun> = {
  'restaurantes-japoneses': { sg: 'restaurante japonés', pl: 'restaurantes japoneses', g: 'm' },
  ramen: { sg: 'sitio de ramen', pl: 'sitios de ramen', g: 'm' },
  sushi: { sg: 'sitio de sushi', pl: 'sitios de sushi', g: 'm' },
  izakayas: { sg: 'izakaya', pl: 'izakayas', g: 'f' },
  'cafeterias-matcha': { sg: 'sitio de matcha y dulces', pl: 'sitios de matcha y dulces', g: 'm' },
  'pastelerias-japonesas': { sg: 'pastelería japonesa', pl: 'pastelerías japonesas', g: 'f' },
  'manga-anime': { sg: 'tienda de manga y anime', pl: 'tiendas de manga y anime', g: 'f' },
  'supermercados-asiaticos': { sg: 'supermercado asiático', pl: 'supermercados asiáticos', g: 'm' },
  librerias: { sg: 'librería', pl: 'librerías', g: 'f' },
  'ceramica-papeleria': { sg: 'tienda de cerámica y papelería', pl: 'tiendas de cerámica y papelería', g: 'f' },
  karaoke: { sg: 'karaoke', pl: 'karaokes', g: 'm' },
  'artes-marciales': { sg: 'dojo', pl: 'dojos', g: 'm' },
  'centros-culturales': { sg: 'centro cultural', pl: 'centros culturales', g: 'm' },
  'jardines-japoneses': { sg: 'jardín japonés', pl: 'jardines japoneses', g: 'm' },
  parques: { sg: 'parque', pl: 'parques', g: 'm' },
};

/** Nombre de cada rama en una frase («5 son de gastronomía»). */
export const ROOT_LABELS: Record<string, string> = {
  gastronomia: 'gastronomía',
  tiendas: 'tiendas',
  cultura: 'cultura',
  naturaleza: 'naturaleza',
  instituciones: 'organismos oficiales',
};

/**
 * Palabras japonesas con encanto que aparecen en nombres de locales. Se busca la
 * palabra entera (sin tildes ni mayúsculas); `words` admite variantes y expresiones
 * de dos palabras («maneki neko»). Deliberadamente fuera: las obvias (sushi, manga,
 * anime, ramen, karaoke, Japón…) y las ambiguas (ryu = «dragón» pero también «escuela»).
 * El orden importa: si un nombre tiene varias, gana la primera de la lista.
 */
export interface NameWord {
  words: string[];
  text: string;
}

export const NAME_WORDS: NameWord[] = [
  { words: ['maneki neko', 'maneki-neko', 'manekineko'], text: '«Maneki-neko» (招き猫) es el «gato que llama»: con la pata en alto invita a entrar a clientes y buena fortuna.' },
  { words: ['kaiten'], text: '«Kaiten» (回転) significa «que gira»: el sushi en cinta lo inventó Yoshiaki Shiraishi en Osaka en 1958.' },
  { words: ['wabi sabi', 'wabi-sabi', 'wabisabi'], text: '«Wabi-sabi» (侘寂) es la belleza de lo imperfecto, lo sencillo y lo pasajero.' },
  { words: ['sakura'], text: '«Sakura» (桜) es el cerezo en flor: su floración, tan breve, recuerda lo efímero de la vida.' },
  { words: ['kitsune'], text: '«Kitsune» (狐) significa «zorro». En el folclore japonés son espíritus astutos y mensajeros de la deidad Inari.' },
  { words: ['neko'], text: '«Neko» (猫) significa «gato». Su primo famoso, el maneki-neko, saluda con la pata para atraer la suerte.' },
  { words: ['matcha'], text: '«Matcha» (抹茶) significa literalmente «té molido»: hojas de té verde cultivadas a la sombra y hechas polvo.' },
  { words: ['izakaya'], text: '«Izakaya» (居酒屋) junta «quedarse» y «sake»: una taberna donde quedarse a beber y picar.' },
  { words: ['dojo'], text: '«Dōjō» (道場) significa «lugar del camino»: donde se practica una vía, como el judo o el kárate.' },
  { words: ['koi'], text: '«Koi» (鯉) es la carpa. Según la leyenda, la que logra remontar la cascada se convierte en dragón.' },
  { words: ['umami'], text: '«Umami» (旨味) es el quinto sabor básico. Le puso nombre el químico Kikunae Ikeda en 1908.' },
  { words: ['omakase'], text: '«Omakase» (お任せ) significa «lo dejo en tus manos»: el chef decide el menú por ti.' },
  { words: ['kintsugi'], text: '«Kintsugi» (金継ぎ) es «unir con oro»: reparar la cerámica rota con laca y polvo de oro, luciendo la cicatriz.' },
  { words: ['ikigai'], text: '«Ikigai» (生き甲斐) es aquello que da sentido a tus días: tu razón de ser.' },
  { words: ['daruma'], text: 'El «daruma» (達磨) es un muñeco sin pupilas: pintas un ojo al pedir un deseo y el otro cuando se cumple.' },
  { words: ['washi'], text: '«Washi» (和紙) es el papel japonés tradicional, hecho a mano con fibras de plantas como el kōzo.' },
  { words: ['kokeshi'], text: 'Las «kokeshi» son muñecas de madera torneada, artesanía tradicional del norte de Japón (Tōhoku).' },
  { words: ['tanuki'], text: 'El «tanuki» (狸) es el perro mapache japonés; en los cuentos, un bromista que cambia de forma.' },
  { words: ['usagi'], text: '«Usagi» (兎) significa «conejo». En Japón se dice que en la luna hay uno machacando mochi.' },
  { words: ['tsuru'], text: '«Tsuru» (鶴) es la grulla, símbolo de longevidad: dicen que quien dobla mil de papel ve cumplido un deseo.' },
  { words: ['kame'], text: '«Kame» (亀) es la tortuga. Un refrán dice que la grulla vive mil años y la tortuga, diez mil.' },
  { words: ['momiji'], text: '«Momiji» (紅葉) son las hojas rojas del arce en otoño; salir a verlas es casi tan popular como el hanami.' },
  { words: ['hanami'], text: '«Hanami» (花見) significa «mirar las flores»: el picnic bajo los cerezos de cada primavera.' },
  { words: ['yuzu'], text: 'El «yuzu» (柚子) es un cítrico japonés muy aromático, entre limón y mandarina.' },
  { words: ['mochi'], text: 'El «mochi» (餅) se hace machacando arroz glutinoso cocido hasta lograr una masa elástica.' },
  { words: ['dorayaki'], text: 'El «dorayaki» (どら焼き) debe su nombre a «dora», el gong: sus dos bizcochitos con anko recuerdan su forma.' },
  { words: ['taiyaki'], text: 'El «taiyaki» (鯛焼き) es un dulce con forma de besugo (tai), un pez que en Japón trae buena suerte.' },
  { words: ['onigiri'], text: '«Onigiri» (お握り) viene de «nigiru», apretar con las manos: así se da forma a la bola de arroz.' },
  { words: ['tempura'], text: 'La tempura llegó a Japón con los misioneros portugueses en el siglo XVI.' },
  { words: ['robata', 'robatayaki'], text: '«Robata» (炉端) significa «junto al fuego»: la parrilla de los pescadores del norte de Japón.' },
  { words: ['teppan', 'teppanyaki'], text: '«Teppanyaki» (鉄板焼き) significa «asado en plancha de hierro».' },
  { words: ['yakitori'], text: '«Yakitori» (焼き鳥) significa «pájaro asado»: brochetas de pollo a la brasa.' },
  { words: ['tonkatsu'], text: 'El «tonkatsu» (豚カツ) es cerdo empanado; «katsu» viene del inglés «cutlet».' },
  { words: ['gyoza', 'gyozas'], text: 'Las «gyōza» (餃子) llegaron a Japón desde China, donde se llaman jiaozi.' },
  { words: ['shabu'], text: '«Shabu-shabu» imita el sonido de la carne al agitarla en el caldo hirviendo.' },
  { words: ['bento'], text: 'El «bentō» (弁当) es la comida en cajita: en Japón, preparar uno bonito es casi un arte.' },
  { words: ['wagyu'], text: '«Wagyū» (和牛) significa literalmente «vaca japonesa».' },
  { words: ['sake'], text: 'En Japón, «sake» (酒) es cualquier bebida alcohólica; el de arroz se llama «nihonshu».' },
  { words: ['gohan'], text: '«Gohan» (ご飯) significa «arroz cocido» y, a la vez, «comida»: así de importante es el arroz.' },
  { words: ['oishii', 'oishi'], text: '«Oishii» (美味しい) es lo que se dice en Japón cuando algo está delicioso.' },
  { words: ['kawaii'], text: '«Kawaii» (可愛い) significa «adorable». ¡Hasta los carteles de obras en Japón lo son!' },
  { words: ['kanpai', 'kampai'], text: '«Kanpai» (乾杯) significa «vaso seco»: es el brindis japonés.' },
  { words: ['arigato', 'arigatou'], text: '«Arigatō» es «gracias»; si quieres quedar aún mejor, «arigatō gozaimasu».' },
  { words: ['nippon', 'nihon'], text: '«Nihon» o «Nippon» (日本), el nombre de Japón, significa «origen del sol».' },
  { words: ['kyoto', 'kioto'], text: '«Kioto» (京都) significa «ciudad capital»: lo fue durante más de mil años.' },
  { words: ['edo'], text: '«Edo» (江戸) era el nombre de Tokio hasta 1868.' },
  { words: ['fuji'], text: 'El monte Fuji (富士山), con 3.776 m, es la cumbre más alta de Japón.' },
  { words: ['sensei'], text: '«Sensei» (先生) significa literalmente «el que nació antes»: maestro.' },
  { words: ['otaku'], text: '«Otaku» (お宅) era una forma muy educada de decir «su casa» antes de ser «fan apasionado».' },
  { words: ['kaiju'], text: '«Kaijū» (怪獣) significa «bestia extraña»: como Godzilla.' },
  { words: ['yokai'], text: 'Los «yōkai» (妖怪) son las criaturas sobrenaturales del folclore japonés.' },
  { words: ['geisha'], text: '«Geisha» (芸者) significa «persona de las artes»: música, danza y conversación.' },
  { words: ['kirin'], text: 'El «kirin» (麒麟) es una criatura mítica que, según la tradición, aparece en tiempos de paz.' },
  { words: ['shogun'], text: '«Shōgun» (将軍) significa «comandante del ejército».' },
  { words: ['hana'], text: '«Hana» (花) significa «flor».' },
  { words: ['kaze'], text: '«Kaze» (風) significa «viento».' },
  { words: ['yama'], text: '«Yama» (山) significa «montaña».' },
  { words: ['tsuki'], text: '«Tsuki» (月) significa «luna».' },
  { words: ['hoshi'], text: '«Hoshi» (星) significa «estrella».' },
  { words: ['sora'], text: '«Sora» (空) significa «cielo».' },
  { words: ['yuki'], text: '«Yuki» (雪) significa «nieve».' },
  { words: ['kumo'], text: '«Kumo» (雲) significa «nube».' },
  { words: ['nami'], text: '«Nami» (波) significa «ola».' },
  { words: ['hikari'], text: '«Hikari» (光) significa «luz».' },
  { words: ['midori'], text: '«Midori» (緑) significa «verde».' },
  { words: ['kokoro'], text: '«Kokoro» (心) significa a la vez «corazón», «mente» y «espíritu».' },
  { words: ['tora'], text: '«Tora» (虎) significa «tigre».' },
  { words: ['kuma'], text: '«Kuma» (熊) significa «oso».' },
];
