-- Import calendari 2027 da bike-advisor.it (Caveja Bike Cup, Tour3Regioni, Italian Supersix Race, Gravel-MTB Tour)
begin;

-- circuiti con abbonamento (quote agonisti)
insert into public.circuiti (nome, categoria, stagione, link, note) values
 ('Caveja Bike Cup', 'mtb', '2027', 'https://www.endu.net/it/events/caveja-bike-cup', '7 prove XC + prova Jolly (non compresa). Cumulativo con Mare e Collina 175 €. Fonte: bike-advisor.it/pages/caveja-bike-cup'),
 ('Tour3Regioni', 'mtb', '2027', 'https://www.endu.net/it/events/tour-3-regioni', 'Granfondo MTB, 8 prove. Cicloturisti 149 € fino al 10/03/2027. Combinati con Supersix e Coppa Toscana. Fonte: bike-advisor.it/pages/tour3regioni'),
 ('Italian Supersix Race', 'mtb', '2027', 'https://www.endu.net/it/events/italian-supersix-race-1', 'Granfondo MTB, 7 prove. Cicloturisti 130 € fino al 09/04/2027. Combinati con T3R e Coppa Toscana. Fonte: bike-advisor.it/pages/supersix-race'),
 ('Gravel-MTB Tour', 'gravel', '2027', 'https://bike-advisor.it/pages/gravel-mtb-tour', 'Cicloturistico gravel e MTB, 6 prove, classifica a km. Fonte: bike-advisor.it/pages/gravel-mtb-tour')
on conflict (nome) do nothing;

insert into public.quote_iscrizione (circuito_id, scadenza, importo)
select c.id, q.scadenza::date, q.importo from public.circuiti c
join (values
 ('Caveja Bike Cup', '2026-12-31', 115), ('Caveja Bike Cup', '2027-02-10', 130),
 ('Tour3Regioni', '2027-01-31', 199), ('Tour3Regioni', '2027-03-10', 230),
 ('Italian Supersix Race', '2027-01-31', 175), ('Italian Supersix Race', '2027-04-09', 200),
 ('Gravel-MTB Tour', '2026-12-31', 135), ('Gravel-MTB Tour', '2027-04-25', 145)
) as q(nome, scadenza, importo) on q.nome = c.nome
where not exists (select 1 from public.quote_iscrizione x where x.circuito_id = c.id);

-- gare già in calendario: si aggiunge solo il circuito
update public.gare set circuito = 'Italian Supersix Race' where data = '2027-04-18' and localita = 'Savigno' and circuito is null;
update public.gare set circuito = 'Gravel-MTB Tour' where data = '2027-05-15' and localita = 'Cattolica' and circuito is null;
update public.gare set circuito = 'Tour3Regioni · Italian Supersix Race' where data = '2027-06-13' and localita = 'Novafeltria' and circuito is null;
update public.gare set circuito = 'Tour3Regioni' where data = '2027-09-12' and localita = 'Sasso Marconi' and circuito is null;

-- gare nuove (saltate se c'è già una gara nello stesso giorno e nella stessa località)
insert into public.gare (data, nome, categoria, tipo, localita, provincia, regione, circuito, link, note)
select v.data::date, v.nome, v.cat, v.tipo, v.loc, v.prov, v.reg, v.circ, v.link, v.note
from (values
 ('2027-02-14','Rimini XC Race','mtb','XC','Rimini','RN','Emilia-Romagna','Caveja Bike Cup','https://bike-advisor.it/pages/caveja-bike-cup',null),
 ('2027-02-21','San Marino XC Race','mtb','XC','Serravalle (Parco Laiala)','RSM','San Marino','Caveja Bike Cup','https://bike-advisor.it/pages/caveja-bike-cup',null),
 ('2027-02-28','Titano XCO','mtb','XC','Parco Montecchio','RSM','San Marino','Caveja Bike Cup','https://bike-advisor.it/pages/caveja-bike-cup',null),
 ('2027-03-14','Granfondo del Syrah','mtb','Granfondo MTB','Cortona','AR','Toscana','Tour3Regioni · Italian Supersix Race','https://bike-advisor.it/pages/tour3regioni',null),
 ('2027-04-04','Monte Ceti XCO','mtb','XC','Ponte S. Maria Maddalena','RN','Emilia-Romagna','Caveja Bike Cup','https://bike-advisor.it/pages/caveja-bike-cup',null),
 ('2027-04-04','Aquila Gravel (cicloturistica)','gravel','Gravel','Lago di Fimon','VI','Veneto','Gravel-MTB Tour','https://bike-advisor.it/pages/gravel-mtb-tour',null),
 ('2027-04-11','Granfondo Sinalunga Bike','mtb','Granfondo MTB','Sinalunga','SI','Toscana','Tour3Regioni · Italian Supersix Race','https://bike-advisor.it/pages/tour3regioni',null),
 ('2027-04-25','Granfondo 9 Fossi MTB Race','mtb','Granfondo MTB','Cingoli','MC','Marche','Tour3Regioni','https://bike-advisor.it/pages/tour3regioni',null),
 ('2027-04-25','9 Fossi Gravel (cicloturistica)','gravel','Gravel','Cingoli','MC','Marche','Gravel-MTB Tour','https://bike-advisor.it/pages/gravel-mtb-tour',null),
 ('2027-05-01','Santa XC Race','mtb','XC','Santarcangelo di Romagna','RN','Emilia-Romagna','Caveja Bike Cup','https://bike-advisor.it/pages/caveja-bike-cup',null),
 ('2027-05-16','Fratta XC Race','mtb','XC','Fratta Terme','FC','Emilia-Romagna','Caveja Bike Cup','https://bike-advisor.it/pages/caveja-bike-cup',null),
 ('2027-05-23','Granfondo Vie di San Francesco','mtb','Granfondo MTB','Pieve Santo Stefano','AR','Toscana','Tour3Regioni','https://bike-advisor.it/pages/tour3regioni',null),
 ('2027-05-29','Gravel del Gigante Bianco (cicloturistica)','gravel','Gravel','Bettolle','SI','Toscana','Gravel-MTB Tour','https://bike-advisor.it/pages/gravel-mtb-tour',null),
 ('2027-06-20','Granfondo Città di Poppi','mtb','Granfondo MTB','Poppi','AR','Toscana','Tour3Regioni · Italian Supersix Race','https://bike-advisor.it/pages/tour3regioni',null),
 ('2027-06-27','San Leo XC Race – Memorial Cristian Pedrosi','mtb','XC','San Leo','RN','Emilia-Romagna','Caveja Bike Cup','https://bike-advisor.it/pages/caveja-bike-cup',null),
 ('2027-07-11','Granfondo Marradi MTB Race','mtb','Granfondo MTB','Marradi','FI','Toscana','Italian Supersix Race','https://bike-advisor.it/pages/supersix-race',null),
 ('2027-08-29','Granfondo Straccabike','mtb','Granfondo MTB','Pratovecchio','AR','Toscana','Tour3Regioni','https://bike-advisor.it/pages/tour3regioni',null),
 ('2027-09-04','La Gialla XCC (prova Jolly)','mtb','XCC','Misano Adriatico','RN','Emilia-Romagna','Caveja Bike Cup','https://bike-advisor.it/pages/caveja-bike-cup','International Bike Festival. Prova Jolly: non compresa nell''abbonamento.'),
 ('2027-09-05','La Spoletonorcia Gravel (cicloturistica)','gravel','Gravel','Scheggino','PG','Umbria','Gravel-MTB Tour','https://bike-advisor.it/pages/gravel-mtb-tour',null),
 ('2027-09-26','Bettona Extreme','mtb','Granfondo MTB','Bettona','PG','Umbria','Italian Supersix Race','https://bike-advisor.it/pages/supersix-race',null),
 ('2027-09-26','Why Gravel (cicloturistica)','gravel','Gravel','Alto Vicentino','VI','Veneto','Gravel-MTB Tour','https://bike-advisor.it/pages/gravel-mtb-tour',null)
) as v(data, nome, cat, tipo, loc, prov, reg, circ, link, note)
where not exists (select 1 from public.gare g where g.data = v.data::date and lower(g.localita) = lower(v.loc) and g.categoria = v.cat);

update public.fonti_gare set ultimo_controllo = now() where url like 'https://bike-advisor.it/%';
commit;

select (select count(*) from public.gare) as gare_totali, (select count(*) from public.circuiti) as circuiti, (select count(*) from public.quote_iscrizione where circuito_id is not null) as quote_circuiti;
