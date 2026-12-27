// weaveWords.js — vocabulary for weaver.js, in the order it is taught. Hand-picked; the
// generated long tail in weaveWordsMore.js is appended to it.
//
// Line format:  kind english icelandic [englishPlural icelandicPlural]     ("_" = space)
//   n noun (nominative)   a adjective (masculine dictionary form)   x invariable word
//   v infinitive, only used after "to"
// Only words with one dominant sense belong here: "time", "like" or "well" would be wrong
// as often as right. After an edit run scripts/build-words.mjs, which checks every word against
// BÍN and three dictionaries; the QA suite rejects words it has not confirmed.

(() => {
    "use strict";
    const TI = (window.__TI__ = window.__TI__ || {});

    // Phrases that never change form. One comes after every PHRASE_EVERY words of the list below.
    const PHRASE_EVERY = 10;
    const PHRASES = `
x of_course auðvitað
x for_example til_dæmis
x at_least að_minnsta_kosti
x last_year í_fyrra
x this_morning í_morgun
x at_home heima
x right_away strax
x no_problem ekkert_mál
x this_year í_ár
x every_day daglega
x because_of vegna
x no_longer ekki_lengur
x in_fact reyndar
x over_there þarna
x all_right allt_í_lagi
x instead_of í_staðinn_fyrir
x this_week í_vikunni
x according_to samkvæmt
x even_though þótt
x on_the_other_hand á_hinn_bóginn
x at_first í_fyrstu
x in_front_of fyrir_framan
x in_general yfirleitt
x such_as svo_sem
x from_here héðan
x from_there þaðan
x as_soon_as um_leið_og
x by_the_way vel_á_minnst
x all_of_a_sudden allt_í_einu
x at_the_same_time um_leið
x this_summer í_sumar
x in_order_to til_þess_að
x on_purpose viljandi
x for_sure ábyggilega
x at_the_moment sem_stendur
x in_spite_of þrátt_fyrir
x rather_than heldur_en
x along_with ásamt
x three_times þrisvar
x here_and_there hér_og_þar
x back_and_forth fram_og_aftur
x on_the_contrary þvert_á_móti
x in_advance fyrirfram
x first_and_foremost fyrst_og_fremst
x now_and_then við_og_við
x without_a_doubt eflaust
x for_the_moment í_bili
x tomorrow_night annað_kvöld
x yesterday_morning í_gærmorgun
x last_summer í_fyrrasumar
x last_winter í_fyrravetur
x in_person persónulega
x free_of_charge ókeypis
x from_the_beginning frá_upphafi
x time_after_time hvað_eftir_annað
x in_a_nutshell í_hnotskurn
x good_night góða_nótt
x good_evening gott_kvöld
`;

    const parse = (list) => list.trim().split(/\n+/).map((line) => {
        const [kind, en, is, ens, iss] = line.split(" ").map((w, i) => w.replace(/_/g, i === 1 ? " " : "\u00a0"));
        return { kind, key: en, forms: ens ? { [en]: is, [ens]: iss } : { [en]: is } };
    });

    // A function, because most frames (ads, embeds) load this file and never need the list.
    TI.weaveWords = () => {
        const phrases = parse(PHRASES);
        return parse(WORDS + TI.weaveWordsMore).flatMap((w, i) =>
            (i + 1) % PHRASE_EVERY === 0 && phrases.length ? [w, phrases.shift()] : [w]);
    };

    const WORDS = `
n day dagur days dagar
x and og
n year ár years ár
a good góður
n people fólk
x not ekki
v be vera
n house hús houses hús
x with með
a new nýr
n friend vinur friends vinir
x never aldrei
n water vatn
a big stór
v see sjá
x always alltaf
n food matur
a old gamall
n book bók books bækur
x or eða
n world heimur
v know vita
a small lítill
x now núna
n week vika weeks vikur
n money peningar
v do gera
x very mjög
n car bíll cars bílar
x maybe kannski
n man maður men menn
n woman kona women konur
n child barn children börn
x today í_dag
v go fara
a bad slæmur
n night nótt nights nætur
x but en
n family fjölskylda families fjölskyldur
a important mikilvægur
v find finna
n city borg cities borgir
x again aftur
n country land countries lönd
v help hjálpa
n name nafn names nöfn
a young ungur
x here hér
n life líf
n problem vandamál problems vandamál
v say segja
x also líka
n morning morgunn mornings morgnar
a beautiful fallegur
n question spurning questions spurningar
x something eitthvað
v buy kaupa
n dog hundur dogs hundar
n month mánuður months mánuðir
x without án
a easy auðveldur
n word orð words orð
v read lesa
n school skóli schools skólar
x often oft
a difficult erfiður
n answer svar answers svör
v eat borða
n game leikur games leikir
x everything allt
n company fyrirtæki companies fyrirtæki
a happy glaður
v think hugsa
x why af_hverju
n cat köttur cats kettir
a cold kaldur
n job starf jobs störf
x tomorrow á_morgun
v learn læra
n story saga stories sögur
a expensive dýr
n idea hugmynd ideas hugmyndir
n coffee kaffi
v understand skilja
a red rauður
n hour klukkutími hours klukkutímar
x yesterday í_gær
n door hurð doors hurðir
v give gefa
a cheap ódýr
n language tungumál languages tungumál
x together saman
n mother móðir mothers mæður
n father faðir fathers feður
v write skrifa
a hot heitur
n movie kvikmynd movies kvikmyndir
x sometimes stundum
n computer tölva computers tölvur
v remember muna
a white hvítur
n news fréttir
x everyone allir
n reason ástæða reasons ástæður
v take taka
a black svartur
n weather veður
n Monday mánudagur Mondays mánudagar
n Tuesday þriðjudagur Tuesdays þriðjudagar
n Wednesday miðvikudagur Wednesdays miðvikudagar
n Thursday fimmtudagur Thursdays fimmtudagar
n Friday föstudagur Fridays föstudagar
n Saturday laugardagur Saturdays laugardagar
n Sunday sunnudagur Sundays sunnudagar
x five fimm
x ten tíu
n brother bróðir brothers bræður
n sister systir sisters systur
v talk tala
a interesting áhugaverður
n room herbergi rooms herbergi
x almost næstum
n minute mínúta minutes mínútur
v wait bíða
a strange skrýtinn
n music tónlist
x soon bráðum
n picture mynd pictures myndir
v try reyna
a dangerous hættulegur
n street gata streets götur
x someone einhver
n girl stelpa girls stelpur
n boy strákur boys strákar
v pay borga
a green grænn
n summer sumar summers sumur
n winter vetur winters vetur
x thanks takk
n example dæmi examples dæmi
v sleep sofa
a blue blár
n evening kvöld evenings kvöld
n price verð
v ask spyrja
a tired þreyttur
n heart hjarta hearts hjörtu
n son sonur sons synir
n daughter dóttir daughters dætur
v work vinna
a strong sterkur
n mountain fjall mountains fjöll
x six sex
x seven sjö
x eight átta
x nine níu
v come koma
a warm hlýr
n doctor læknir doctors læknar
n parents foreldrar
v have hafa
a hungry svangur
n bread brauð
n milk mjólk
v drink drekka
a angry reiður
n road vegur roads vegir
n sun sól
v walk ganga
a true sannur
n tree tré trees tré
n fish fiskur
v believe trúa
a wrong rangur
n kitchen eldhús kitchens eldhús
n bed rúm beds rúm
v forget gleyma
a sick veikur
n window gluggi windows gluggar
n table borð tables borð
v send senda
a rich ríkur
n teacher kennari teachers kennarar
n student nemandi students nemendur
v choose velja
a poor fátækur
n eye auga eyes augu
n hand hönd hands hendur
v sell selja
a funny fyndinn
n war stríð wars stríð
n snow snjór
v hear heyra
a safe öruggur
n rain rigning
n wind vindur winds vindar
v love elska
a ready tilbúinn
n horse hestur horses hestar
n bird fugl birds fuglar
v build byggja
a yellow gulur
n trip ferð trips ferðir
n police lögregla
v travel ferðast
a boring leiðinlegur
n dream draumur dreams draumar
n birthday afmæli birthdays afmæli
v drive keyra
a short stuttur
n decision ákvörðun decisions ákvarðanir
n solution lausn solutions lausnir
v cook elda
a famous frægur
n opinion skoðun opinions skoðanir
n goal markmið goals markmið
v teach kenna
a healthy heilbrigður
n difference munur
n health heilsa
v follow fylgja
a heavy þungur
n mistakes mistök
n future framtíð
v die deyja
a brown brúnn
n person manneskja
n thing hlutur things hlutir
v swim synda
a gray grár
a grey grár
x hundred hundrað
x thousand þúsund
n million milljón millions milljónir
v laugh hlæja
a dirty skítugur
n fire eldur fires eldar
n ice ís
v fly fljúga
a wet blautur
n sea sjór
n island eyja islands eyjur
v sing syngja
a dry þurr
n beer bjór beers bjórar
n meat kjöt
v dance dansa
a empty tómur
n cheese ostur
n apple epli apples epli
v cry gráta
a sad dapur
n chair stóll chairs stólar
n clothes föt
v hate hata
a slow hægur
n hospital sjúkrahús hospitals sjúkrahús
n airport flugvöllur airports flugvellir
v kill drepa
a smart snjall
n hotel hótel hotels hótel
n restaurant veitingastaður restaurants veitingastaðir
a stupid heimskur
n wife eiginkona wives eiginkonur
n husband eiginmaður husbands eiginmenn
a brave hugrakkur
n government ríkisstjórn governments ríkisstjórnir
n president forseti presidents forsetar
n society samfélag societies samfélög
n culture menning
a real raunverulegur
n gift gjöf gifts gjafir
n flower blóm flowers blóm
n beach strönd beaches strendur
n forest skógur forests skógar
n body líkami bodies líkamar
n blood blóð
n hair hár
n tooth tönn teeth tennur
n mouth munnur
n nose nef
n ear eyra ears eyru
n finger fingur fingers fingur
n shoe skór shoes skór
n knife hnífur knives hnífar
n garden garður gardens garðar
n farmer bóndi farmers bændur
n neighbor nágranni neighbors nágrannar
n neighbour nágranni neighbours nágrannar
n church kirkja churches kirkjur
n king konungur kings konungar
n queen drottning queens drottningar
n bridge brú bridges brýr
n boat bátur boats bátar
n bike hjól bikes hjól
n airplane flugvél airplanes flugvélar
n newspaper dagblað newspapers dagblöð
n song lag songs lög
n art list
n science vísindi
n knowledge þekking
n truth sannleikur
n peace friður
n strength styrkur
n happiness hamingja
n joy gleði
n anger reiði
n color litur colors litir
n colour litur colours litir
n autumn haust
n air loft
n moon tungl
n earth jörð
n volcano eldfjall volcanoes eldfjöll
n north norður
n south suður
n east austur
n west vestur
n January janúar
n February febrúar
n April apríl
n July júlí
n August ágúst
n October október
n November nóvember
n December desember
x everywhere alls_staðar
x however hins_vegar
x therefore þess_vegna
x especially sérstaklega
x probably líklega
x finally loksins
x suddenly skyndilega
x immediately strax
x perhaps ef_til_vill
x unfortunately því_miður
x exactly nákvæmlega
x completely algjörlega
x usually yfirleitt
x rarely sjaldan
x sadly því_miður
x slowly hægt
x unless nema
x although þótt
x because af_því_að
x outside úti
x inside inni
x downstairs niðri
x abroad erlendis
x nobody enginn
x somewhere einhversstaðar
x nowhere hvergi
x certainly vissulega
x seriously alvarlega
x actually reyndar
x particularly sérstaklega
x simultaneously samtímis
x eleven ellefu
x twelve tólf
x twenty tuttugu
x thirty þrjátíu
x forty fjörutíu
x fifty fimmtíu
x sixty sextíu
x twice tvisvar
v become verða
v happen gerast
v decide ákveða
v explain útskýra
v change breyta
v begin byrja
v stop stoppa
v open opna
v close loka
v lose tapa
v meet hitta
v hope vona
v need þurfa
v answer svara
v use nota
v create skapa
v improve bæta
v discuss ræða
v describe lýsa
v refuse neita
v allow leyfa
v protect vernda
v destroy eyðileggja
v fix laga
v repair lagfæra
v clean þrífa
v wash þvo
v cut skera
v throw henda
v carry bera
v lift lyfta
v push ýta
v pull toga
v jump stökkva
v climb klifra
v fall detta
v steal stela
v hide fela
v search leita
v show sýna
v listen hlusta
v whisper hvísla
v shout öskra
v smile brosa
v kiss kyssa
v hug faðma
v invite bjóða
v visit heimsækja
v leave fara
v arrive koma
v rest hvíla
v draw teikna
v paint mála
v count telja
v measure mæla
v solve leysa
v prove sanna
v guess giska
v recognize þekkja
v regret iðrast
v thank þakka
v forgive fyrirgefa
v trust treysta
v lie ljúga
v promise lofa
v warn vara
v threaten hóta
v complain kvarta
v support styðja
v lead leiða
v win sigra
v spend eyða
v lend lána
v own eiga
v grow vaxa
v bake baka
v boil sjóða
v fry steikja
v taste smakka
v smell lykta
v touch snerta
v breathe anda
v cough hósta
v dig grafa
v plant gróðursetja
v collect safna
v print prenta
v translate þýða
v publish birta
v connect tengja
v calculate reikna
v investigate rannsaka
v ski skíða
v hunt veiða
v pray biðja
v move flytja
v rent leigja
v hire ráða
v quit hætta
v share deila
v copy afrita
v kick sparka
v bite bíta
v burn brenna
v freeze frjósa
v melt bráðna
v shine skína
v knit prjóna
v sew sauma
v celebrate fagna
v complete ljúka
v prepare undirbúa
v reduce minnka
v increase auka
v remove fjarlægja
v respect virða
v admit viðurkenna
v argue rífast
v judge dæma
v punish refsa
v serve þjóna
a possible mögulegur
a impossible ómögulegur
a necessary nauðsynlegur
a serious alvarlegur
a simple einfaldur
a complicated flókinn
a terrible hræðilegur
a wonderful dásamlegur
a perfect fullkominn
a similar svipaður
a special sérstakur
a normal venjulegur
a common algengur
a rare sjaldgæfur
a useful gagnlegur
a useless gagnslaus
a popular vinsæll
a dead dauður
a alive lifandi
a afraid hræddur
a scary ógnvekjandi
a lonely einmana
a proud stoltur
a jealous afbrýðisamur
a nervous stressaður
a calm rólegur
a curious forvitinn
a surprised hissa
a disappointed vonsvikinn
a grateful þakklátur
a honest heiðarlegur
a friendly vingjarnlegur
a polite kurteis
a rude dónalegur
a lazy latur
a generous örlátur
a selfish eigingjarn
a careful varkár
a careless kærulaus
a clever sniðugur
a wise vitur
a crazy brjálaður
a ridiculous fáránlegur
a sweet sætur
a sour súr
a bitter bitur
a salty saltur
a delicious ljúffengur
a thirsty þyrstur
a drunk fullur
a sober edrú
a pregnant óléttur
a blind blindur
a deaf heyrnarlaus
a naked nakinn
a wide breiður
a narrow þröngur
a deep djúpur
a tall hávaxinn
a thin þunnur
a thick þykkur
a sharp beittur
a soft mjúkur
a rough hrjúfur
a smooth sléttur
a huge risastór
a tiny pínulítill
a broken brotinn
a modern nútímalegur
a ancient forn
a political pólitískur
a economic efnahagslegur
a social félagslegur
a public opinber
a private einkarekinn
a legal löglegur
a illegal ólöglegur
a national þjóðlegur
a international alþjóðlegur
a foreign erlendur
a local staðbundinn
a financial fjárhagslegur
a scientific vísindalegur
a historical sögulegur
a religious trúaður
a medical læknisfræðilegur
a physical líkamlegur
a mental geðrænn
a natural náttúrulegur
a dark dimmur
a bright bjartur
a loud hávær
a silent þögull
a pink bleikur
a purple fjólublár
a golden gullinn
a guilty sekur
a innocent saklaus
a responsible ábyrgur
a independent sjálfstæður
a available tiltækur
a successful farsæll
a talented hæfileikaríkur
a reliable áreiðanlegur
a comfortable þægilegur
a uncomfortable óþægilegur
a painful sársaukafullur
a unhealthy óhollur
a fresh ferskur
a frozen frosinn
a raw hrár
a rotten rotinn
a ugly ljótur
a cute sætur
a married giftur
a divorced fráskilinn
a windy hvass
a cloudy skýjaður
a slippery háll
a annual árlegur
a daily daglegur
a weekly vikulegur
a permanent varanlegur
a temporary tímabundinn
a sudden skyndilegur
a unexpected óvæntur
a obvious augljós
a mysterious dularfullur
a powerful öflugur
a cruel grimmur
a evil illur
a holy heilagur
a exciting spennandi
a exhausted uppgefinn
a satisfied ánægður
a worried áhyggjufullur
a shy feiminn
a stubborn þrjóskur
a impatient óþolinmóður
a ambitious metnaðarfullur
a digital stafrænn
a automatic sjálfvirkur
a incredible ótrúlegur
a excellent frábær
a fantastic stórkostlegur
a awful agalegur
a unnecessary ónauðsynlegur
a unusual óvenjulegur
a unknown óþekktur
a unfair ósanngjarn
a fair sanngjarn
a equal jafn
a final endanlegur
a homeless heimilislaus
a unemployed atvinnulaus
n birth fæðing births fæðingar
n death dauði
n love ást
n marriage hjónaband marriages hjónabönd
n wedding brúðkaup weddings brúðkaup
n funeral jarðarför funerals jarðarfarir
n divorce skilnaður divorces skilnaðir
n childhood æska
n baby ungbarn babies ungbörn
n teenager unglingur teenagers unglingar
n grandmother amma grandmothers ömmur
n grandma amma
n grandfather afi grandfathers afar
n aunt frænka aunts frænkur
n uncle frændi uncles frændur
n cousin frændi
n twins tvíburar
n boyfriend kærasti boyfriends kærastar
n girlfriend kærasta girlfriends kærustur
n mom mamma moms mömmur
n dad pabbi dads pabbar
n guest gestur guests gestir
n enemy óvinur enemies óvinir
n hero hetja heroes hetjur
n colleague samstarfsmaður colleagues samstarfsmenn
n boss yfirmaður bosses yfirmenn
n employee starfsmaður employees starfsmenn
n lawyer lögfræðingur lawyers lögfræðingar
n judges dómarar
n nurse hjúkrunarfræðingur nurses hjúkrunarfræðingar
n dentist tannlæknir dentists tannlæknar
n engineer verkfræðingur engineers verkfræðingar
n scientist vísindamaður scientists vísindamenn
n artist listamaður artists listamenn
n author höfundur authors höfundar
n writer rithöfundur writers rithöfundar
n journalist blaðamaður journalists blaðamenn
n actor leikari actors leikarar
n singer söngvari singers söngvarar
n musician tónlistarmaður musicians tónlistarmenn
n carpenter smiður carpenters smiðir
n electrician rafvirki electricians rafvirkjar
n plumber pípulagningamaður plumbers pípulagningamenn
n baker bakari bakers bakarar
n butcher slátrari butchers slátrarar
n chef kokkur chefs kokkar
n waiter þjónn waiters þjónar
n fisherman sjómaður fishermen sjómenn
n sailor sjómaður sailors sjómenn
n soldier hermaður soldiers hermenn
n pilot flugmaður pilots flugmenn
n priest prestur priests prestar
n thief þjófur thieves þjófar
n criminal glæpamaður criminals glæpamenn
n murderer morðingi murderers morðingjar
n witness vitni witnesses vitni
n victim fórnarlamb victims fórnarlömb
n prisoner fangi prisoners fangar
n politician stjórnmálamaður politicians stjórnmálamenn
n politics stjórnmál
n minister ráðherra ministers ráðherrar
n citizen ríkisborgari citizens ríkisborgarar
n leader leiðtogi leaders leiðtogar
n owner eigandi owners eigendur
n customer viðskiptavinur customers viðskiptavinir
n passenger farþegi passengers farþegar
n tourist ferðamaður tourists ferðamenn
n driver bílstjóri drivers bílstjórar
n member meðlimur members meðlimir
n expert sérfræðingur experts sérfræðingar
n angel engill angels englar
n devil djöfull devils djöflar
n ghost draugur ghosts draugar
n witch norn witches nornir
n giant risi giants risar
n troll tröll trolls tröll
n elf álfur elves álfar
n dragon dreki dragons drekar
n god guð gods guðir
n soul sál souls sálir
n religion trúarbrögð
n heaven himnaríki
n hell helvíti
n sky himinn
n cloud ský clouds ský
n storm stormur storms stormar
n thunder þrumur
n lightning elding
n fog þoka
n rainbow regnbogi rainbows regnbogar
n temperature hitastig
n season árstíð seasons árstíðir
n nature náttúra
n environment umhverfi
n climate loftslag
n planet reikistjarna planets reikistjörnur
n ocean haf oceans höf
n waterfall foss waterfalls fossar
n glacier jökull glaciers jöklar
n lava hraun
n earthquake jarðskjálfti earthquakes jarðskjálftar
n valley dalur valleys dalir
n desert eyðimörk deserts eyðimerkur
n hill hæð hills hæðir
n cave hellir caves hellar
n cliff klettur cliffs klettar
n stone steinn stones steinar
n sand sandur
n mud leðja
n grass gras
n leaf lauf leaves lauf
n root rót roots rætur
n seed fræ seeds fræ
n rose rós roses rósir
n animal dýr animals dýr
n puppy hvolpur puppies hvolpar
n kitten kettlingur kittens kettlingar
n cow kýr cows kýr
n bull naut bulls naut
n calf kálfur calves kálfar
n pig svín pigs svín
n goat geit goats geitur
n lamb lamb lambs lömb
n chicken kjúklingur chickens kjúklingar
n duck önd ducks endur
n goose gæs geese gæsir
n swan svanur swans svanir
n eagle örn eagles ernir
n raven hrafn ravens hrafnar
n owl ugla owls uglur
n puffin lundi puffins lundar
n mouse mús mice mýs
n rat rotta rats rottur
n rabbit kanína rabbits kanínur
n fox refur foxes refir
n wolf úlfur wolves úlfar
n bears birnir
n lion ljón lions ljón
n tiger tígrisdýr tigers tígrisdýr
n elephant fíll elephants fílar
n monkey api monkeys apar
n snake snákur snakes snákar
n frog froskur frogs froskar
n turtle skjaldbaka turtles skjaldbökur
n whale hvalur whales hvalir
n dolphin höfrungur dolphins höfrungar
n shark hákarl sharks hákarlar
n seals selir
n salmon lax
n cod þorskur
n shrimp rækja
n spider könguló spiders köngulær
n bee býfluga bees býflugur
n butterfly fiðrildi butterflies fiðrildi
n ant maur ants maurar
n worm ormur worms ormar
n breakfast morgunmatur
n lunch hádegismatur
n dinner kvöldmatur
n meal máltíð meals máltíðir
n soup súpa soups súpur
n sauce sósa sauces sósur
n salad salat salads salöt
n sandwich samloka sandwiches samlokur
n butter smjör
n cream rjómi
n sugar sykur
n salt salt
n pepper pipar
n honey hunang
n rice hrísgrjón
n potato kartafla potatoes kartöflur
n tomato tómatur tomatoes tómatar
n onion laukur onions laukar
n garlic hvítlaukur
n carrot gulrót carrots gulrætur
n cucumber gúrka cucumbers gúrkur
n mushroom sveppur mushrooms sveppir
n vegetables grænmeti
n fruit ávöxtur fruits ávextir
n banana banani bananas bananar
n orange appelsína oranges appelsínur
n lemon sítróna lemons sítrónur
n strawberry jarðarber strawberries jarðarber
n blueberries bláber
n grapes vínber
n pear pera pears perur
n nuts hnetur
n cake kaka cakes kökur
n chocolate súkkulaði
n candy nammi
n pancakes pönnukökur
n sausage pylsa sausages pylsur
n bacon beikon
n ham skinka
n beef nautakjöt
n pork svínakjöt
n tea te
n juice safi
n wine vín
n alcohol áfengi
n bottle flaska bottles flöskur
n cup bolli cups bollar
n plate diskur plates diskar
n bowl skál bowls skálar
n fork gaffall forks gafflar
n spoon skeið spoons skeiðar
n pan panna pans pönnur
n oven ofn ovens ofnar
n refrigerator ísskápur
n fridge ísskápur
n recipe uppskrift recipes uppskriftir
n hunger hungur
n thirst þorsti
n homes heimili
n apartment íbúð apartments íbúðir
n buildings byggingar
n roof þak roofs þök
n wall veggur walls veggir
n floor gólf floors gólf
n ceiling loft
n stairs stigi
n bedroom svefnherbergi bedrooms svefnherbergi
n bathroom baðherbergi bathrooms baðherbergi
n toilet klósett toilets klósett
n shower sturta showers sturtur
n bathtub baðkar
n basement kjallari basements kjallarar
n garage bílskúr garages bílskúrar
n fence girðing fences girðingar
n keys lyklar
n lamp lampi lamps lampar
n candle kerti candles kerti
n mirror spegill mirrors speglar
n sofa sófi sofas sófar
n couch sófi couches sófar
n desk skrifborð desks skrifborð
n shelf hilla shelves hillur
n closet skápur closets skápar
n drawer skúffa drawers skúffur
n pillow koddi pillows koddar
n blanket teppi blankets teppi
n carpet teppi carpets teppi
n curtains gluggatjöld
n towel handklæði towels handklæði
n soap sápa
n toothbrush tannbursti
n clock klukka clocks klukkur
n television sjónvarp
n camera myndavél cameras myndavélar
n radio útvarp
n battery rafhlaða batteries rafhlöður
n electricity rafmagn
n machine vél machines vélar
n tool verkfæri tools verkfæri
n hammer hamar hammers hamrar
n rope reipi ropes reipi
n scissors skæri
n needle nál needles nálar
n thread þráður threads þræðir
n wool ull
n leather leður
n gold gull
n silver silfur
n iron járn
n steel stál
n wood viður
n plastic plast
n glass gler
n oil olía
n coal kol
n dust ryk
n smoke reykur
n trash rusl
n garbage rusl
n garment flík garments flíkur
n shirt skyrta shirts skyrtur
n sweater peysa sweaters peysur
n pants buxur
n trousers buxur
n jeans gallabuxur
n skirt pils skirts pils
n dress kjóll dresses kjólar
n jacket jakki jackets jakkar
n coat kápa coats kápur
n hat hattur hats hattar
n gloves hanskar
n mittens vettlingar
n scarf trefill scarves treflar
n socks sokkar
n underwear nærföt
n boots stígvél
n belt belti belts belti
n pocket vasi pockets vasar
n button hnappur buttons hnappar
n glasses gleraugu
n sunglasses sólgleraugu
n ring hringur rings hringar
n necklace hálsmen necklaces hálsmen
n bag poki bags pokar
n backpack bakpoki backpacks bakpokar
n suitcase ferðataska suitcases ferðatöskur
n wallet veski wallets veski
n umbrella regnhlíf umbrellas regnhlífar
n toy leikfang toys leikföng
n doll dúkka dolls dúkkur
n ball bolti balls boltar
n face andlit faces andlit
n forehead enni
n cheek kinn cheeks kinnar
n chin haka
n beard skegg beards skegg
n lips varir
n tongue tunga tongues tungur
n neck háls necks hálsar
n throat háls
n shoulder öxl shoulders axlir
n arm handleggur arms handleggir
n elbow olnbogi elbows olnbogar
n wrist úlnliður wrists úlnliðir
n thumb þumall
n chest brjóstkassi
n stomach magi
n belly magi
n knee hné knees hné
n ankle ökkli ankles ökklar
n leg fótleggur legs fótleggir
n heel hæll heels hælar
n toe tá toes tær
n skin húð
n bone bein bones bein
n muscle vöðvi muscles vöðvar
n brain heili brains heilar
n lungs lungu
n liver lifur
n kidney nýra kidneys nýru
n voice rödd voices raddir
n tears tár
n sweat sviti
n pain sársauki
n headache höfuðverkur headaches höfuðverkir
n fever hiti
n disease sjúkdómur diseases sjúkdómar
n illness veikindi
n cancer krabbamein
n infection sýking infections sýkingar
n allergy ofnæmi
n wound sár wounds sár
n injuries meiðsli
n medicine lyf medicines lyf
n pill pilla pills pillur
n vaccine bóluefni vaccines bóluefni
n surgery skurðaðgerð surgeries skurðaðgerðir
n ambulance sjúkrabíll ambulances sjúkrabílar
n pharmacy apótek pharmacies apótek
n accident slys accidents slys
n emergency neyðarástand
n courage hugrekki
n shame skömm
n guilt sekt
n hatred hatur
n jealousy afbrýðisemi
n loneliness einmanaleiki
n sorrow sorg
n grief sorg
n feelings tilfinningar
n thoughts hugsanir
n memory minning memories minningar
n imagination ímyndunarafl
n wisdom viska
n intelligence greind
n stupidity heimska
n patience þolinmæði
n honesty heiðarleiki
n friendship vinátta
n freedom frelsi
n justice réttlæti
n equality jafnrétti
n democracy lýðræði
n elections kosningar
n parliament þing parliaments þing
n nation þjóð nations þjóðir
n constitution stjórnarskrá constitutions stjórnarskrár
n laws lög
n rule regla rules reglur
n crime glæpur crimes glæpir
n murder morð murders morð
n theft þjófnaður thefts þjófnaðir
n violence ofbeldi
n prison fangelsi prisons fangelsi
n punishment refsing punishments refsingar
n army her armies herir
n weapon vopn weapons vopn
n gun byssa guns byssur
n sword sverð swords sverð
n bomb sprengja bombs sprengjur
n victory sigur victories sigrar
n defeat ósigur defeats ósigrar
n economy efnahagslíf
n business viðskipti
n market markaður markets markaðir
n bank banki banks bankar
n loan lán loans lán
n debt skuld debts skuldir
n tax skattur taxes skattar
n salary laun salaries laun
n wages laun
n receipt kvittun receipts kvittanir
n discount afsláttur discounts afslættir
n profit hagnaður
n insurance trygging
n contract samningur contracts samningar
n agreement samkomulag
n meetings fundir
n office skrifstofa offices skrifstofur
n factory verksmiðja factories verksmiðjur
n industry iðnaður
n agriculture landbúnaður
n tourism ferðaþjónusta
n vacation frí vacations frí
n holiday frídagur holidays frídagar
n Christmas jól
n Easter páskar
n luggage farangur
n passport vegabréf passports vegabréf
n ticket miði tickets miðar
n map kort maps kort
n borders landamæri
n harbor höfn harbors hafnir
n highway þjóðvegur highways þjóðvegir
n tunnels göng
n sidewalk gangstétt sidewalks gangstéttir
n traffic umferð
n bicycle reiðhjól bicycles reiðhjól
n bus strætó
n truck vörubíll trucks vörubílar
n tractor dráttarvél tractors dráttarvélar
n motorcycle mótorhjól motorcycles mótorhjól
n helicopter þyrla helicopters þyrlur
n ferry ferja ferries ferjur
n ship skip ships skip
n wheel hjól wheels hjól
n engine vél engines vélar
n tire dekk tires dekk
n fuel eldsneyti
n gasoline bensín
n speed hraði
n distance fjarlægð distances fjarlægðir
n direction átt directions áttir
n town bær towns bæir
n village þorp villages þorp
n suburb úthverfi suburbs úthverfi
n museum safn museums söfn
n theater leikhús theaters leikhús
n castle kastali castles kastalar
n palace höll palaces hallir
n tower turn towers turnar
n statue stytta statues styttur
n cemetery kirkjugarður cemeteries kirkjugarðar
n grave gröf graves grafir
n pool laug pools laugar
n university háskóli universities háskólar
n kindergarten leikskóli kindergartens leikskólar
n classroom skólastofa classrooms skólastofur
n education menntun
n homework heimavinna
n exam próf exams próf
n dictionary orðabók dictionaries orðabækur
n sentence setning sentences setningar
n grammar málfræði
n pronunciation framburður
n translation þýðing translations þýðingar
n chapter kafli chapters kaflar
n page síða pages síður
n poem ljóð poems ljóð
n poetry ljóðlist
n novel skáldsaga novels skáldsögur
n magazine tímarit magazines tímarit
n article grein articles greinar
n letter bréf letters bréf
n envelope umslag envelopes umslög
n pencil blýantur pencils blýantar
n pen penni pens pennar
n mathematics stærðfræði
n physics eðlisfræði
n chemistry efnafræði
n biology líffræði
n philosophy heimspeki
n psychology sálfræði
n history saga
n research rannsókn
n experiment tilraun experiments tilraunir
n theory kenning theories kenningar
n discovery uppgötvun discoveries uppgötvanir
n invention uppfinning inventions uppfinningar
n technology tækni
n internet internet
n website vefsíða websites vefsíður
n password lykilorð passwords lykilorð
n keyboard lyklaborð keyboards lyklaborð
n screen skjár screens skjáir
n software hugbúnaður
n user notandi users notendur
n messages skilaboð
n mail póstur
n advertisement auglýsing advertisements auglýsingar
n information upplýsingar
n data gögn
n fact staðreynd facts staðreyndir
n secret leyndarmál secrets leyndarmál
n rumor orðrómur rumors orðrómar
n joke brandari jokes brandarar
n conversation samtal conversations samtöl
n discussion umræða discussions umræður
n explanation útskýring explanations útskýringar
n description lýsing descriptions lýsingar
n advice ráð
n suggestion tillaga suggestions tillögur
n plan áætlun plans áætlanir
n purpose tilgangur
n consequence afleiðing consequences afleiðingar
n possibility möguleiki possibilities möguleikar
n opportunity tækifæri opportunities tækifæri
n choice val choices völ
n advantage kostur advantages kostir
n disadvantage ókostur disadvantages ókostir
n danger hætta dangers hættur
n risk áhætta
n safety öryggi
n success velgengni
n effort fyrirhöfn
n attempt tilraun attempts tilraunir
n habit vani habits vanar
n tradition hefð traditions hefðir
n behavior hegðun
n character persóna characters persónur
n personality persónuleiki personalities persónuleikar
n talent hæfileiki talents hæfileikar
n skill færni
n hobby áhugamál hobbies áhugamál
n sport íþrótt sports íþróttir
n football fótbolti
n soccer fótbolti
n basketball körfubolti
n handball handbolti
n chess skák
n team lið teams lið
n player leikmaður players leikmenn
n coach þjálfari coaches þjálfarar
n competition keppni competitions keppnir
n tournament mót tournaments mót
n prizes verðlaun
n concerts tónleikar
n band hljómsveit bands hljómsveitir
n guitar gítar guitars gítarar
n piano píanó pianos píanó
n violin fiðla violins fiðlur
n drums trommur
n paintings málverk
n film kvikmynd films kvikmyndir
n scene atriði scenes atriði
n beginning upphaf
n corner horn corners horn
n edge brún edges brúnir
n surface yfirborð
n hole gat holes göt
n line lína lines línur
n circle hringur circles hringir
n triangle þríhyrningur triangles þríhyrningar
n size stærð sizes stærðir
n weight þyngd weights þyngdir
n length lengd lengths lengdir
n depth dýpt depths dýptir
n shape lögun
n pieces bitar
n pair par pairs pör
n group hópur groups hópar
n numbers tölur
n century öld centuries aldir
n decade áratugur decades áratugir
n midnight miðnætti
n noon hádegi
n weekend helgi weekends helgar
n moment augnablik moments augnablik
n calendar dagatal calendars dagatöl
n age aldur
n silence þögn
n noise hávaði
n shadow skuggi shadows skuggar
n darkness myrkur
n lights ljós
n heat hiti
n energy orka
n miracle kraftaverk miracles kraftaverk
n magic galdur
n adventure ævintýri adventures ævintýri
n dwarf dvergur dwarves dvergar
n prince prins princes prinsar
n princess prinsessa princesses prinsessur
n crown kóróna crowns kórónur
n flag fáni flags fánar
n gate hlið gates hlið
n path stígur paths stígar
n bench bekkur benches bekkir
n playground leikvöllur playgrounds leikvellir
n tent tjald tents tjöld
n bucket fata buckets fötur
n basket karfa baskets körfur
n box kassi boxes kassar
n package pakki packages pakkar
n lid lok lids lok
n cigarette sígaretta cigarettes sígarettur
n mask gríma masks grímur
n helmet hjálmur helmets hjálmar
n uniform einkennisbúningur uniforms einkennisbúningar
n nightmare martröð nightmares martraðir
n Icelander Íslendingur Icelanders Íslendingar
n Iceland Ísland
n Norway Noregur
n Sweden Svíþjóð
n Denmark Danmörk
n Finland Finnland
n Germany Þýskaland
n France Frakkland
n Spain Spánn
n Italy Ítalía
n England England
n Scotland Skotland
n Ireland Írland
n Greenland Grænland
n Russia Rússland
n China Kína
n Europe Evrópa
n Poland Pólland
`;
})();
