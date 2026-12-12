-- Semana 7–13. Caja es la sección inferida del bloque superior sin título.
-- Contratos simulados: FT para los cuatro totales de 40 horas.
create or replace function public.tl_new() returns jsonb language plpgsql security definer set search_path='' as $$
declare s jsonb:='{
 "version": "nomina-foto-1",
 "people": [
  {
   "id": "jhoel",
   "name": "Jhoel",
   "skills": [
    "Caja"
   ],
   "contract": "PT"
  },
  {
   "id": "nathaly",
   "name": "Nathaly",
   "skills": [
    "Caja"
   ],
   "contract": "PT"
  },
  {
   "id": "yordan",
   "name": "Yordan",
   "skills": [
    "Caja"
   ],
   "contract": "PT"
  },
  {
   "id": "sandy",
   "name": "Sandy",
   "skills": [
    "Caja"
   ],
   "contract": "PT"
  },
  {
   "id": "gema",
   "name": "Gema",
   "skills": [
    "Caja"
   ],
   "contract": "PT"
  },
  {
   "id": "kenia",
   "name": "Kenia",
   "skills": [
    "Caja"
   ],
   "contract": "PT"
  },
  {
   "id": "nailin",
   "name": "Nailin",
   "skills": [
    "Caja"
   ],
   "contract": "PT"
  },
  {
   "id": "george",
   "name": "George",
   "skills": [
    "Caja"
   ],
   "contract": "PT"
  },
  {
   "id": "miguel",
   "name": "Miguel",
   "skills": [
    "Caja"
   ],
   "contract": "PT"
  },
  {
   "id": "allan",
   "name": "Allan",
   "skills": [
    "Caja"
   ],
   "contract": "PT"
  },
  {
   "id": "cesar",
   "name": "Cesar",
   "skills": [
    "Caja"
   ],
   "contract": "PT"
  },
  {
   "id": "david",
   "name": "David",
   "skills": [
    "Caja"
   ],
   "contract": "PT"
  },
  {
   "id": "nuevo",
   "name": "Nuevo",
   "skills": [
    "Caja"
   ],
   "contract": "PT"
  },
  {
   "id": "andrea",
   "name": "Andrea",
   "skills": [
    "Anfitriona"
   ],
   "contract": "PT"
  },
  {
   "id": "karen",
   "name": "Karen",
   "skills": [
    "Anfitriona"
   ],
   "contract": "75"
  },
  {
   "id": "enrique",
   "name": "Enrique",
   "skills": [
    "Cocina"
   ],
   "contract": "FT"
  },
  {
   "id": "ramiro",
   "name": "Ramiro",
   "skills": [
    "Cocina"
   ],
   "contract": "FT"
  },
  {
   "id": "jorge",
   "name": "Jorge",
   "skills": [
    "Cocina"
   ],
   "contract": "FT"
  },
  {
   "id": "anthony",
   "name": "Anthony",
   "skills": [
    "Cocina"
   ],
   "contract": "PT"
  },
  {
   "id": "freddy",
   "name": "Freddy",
   "skills": [
    "Cocina",
    "Caja"
   ],
   "contract": "PT"
  },
  {
   "id": "adrian",
   "name": "Adrian",
   "skills": [
    "Barra"
   ],
   "contract": "PT"
  },
  {
   "id": "andy",
   "name": "Andy",
   "skills": [
    "Barra"
   ],
   "contract": "PT"
  },
  {
   "id": "joel",
   "name": "Joel",
   "skills": [
    "Barra"
   ],
   "contract": "PT"
  },
  {
   "id": "jeison",
   "name": "Jeison",
   "skills": [
    "Apoyo"
   ],
   "contract": "FT"
  }
 ],
 "shifts": [
  {
   "id": "jhoel4",
   "p": "jhoel",
   "d": 4,
   "a": 14,
   "b": 22,
   "sec": "Caja"
  },
  {
   "id": "jhoel5",
   "p": "jhoel",
   "d": 5,
   "a": 13,
   "b": 21,
   "sec": "Caja"
  },
  {
   "id": "jhoel6",
   "p": "jhoel",
   "d": 6,
   "a": 13,
   "b": 21,
   "sec": "Caja"
  },
  {
   "id": "nathaly0",
   "p": "nathaly",
   "d": 0,
   "a": 13,
   "b": 17,
   "sec": "Caja"
  },
  {
   "id": "nathaly5",
   "p": "nathaly",
   "d": 5,
   "a": 12,
   "b": 20,
   "sec": "Caja"
  },
  {
   "id": "nathaly6",
   "p": "nathaly",
   "d": 6,
   "a": 12,
   "b": 20,
   "sec": "Caja"
  },
  {
   "id": "yordan1",
   "p": "yordan",
   "d": 1,
   "a": 13,
   "b": 17,
   "sec": "Caja"
  },
  {
   "id": "yordan2",
   "p": "yordan",
   "d": 2,
   "a": 18,
   "b": 22,
   "sec": "Caja"
  },
  {
   "id": "yordan3",
   "p": "yordan",
   "d": 3,
   "a": 16,
   "b": 22,
   "sec": "Caja"
  },
  {
   "id": "yordan4",
   "p": "yordan",
   "d": 4,
   "a": 11,
   "b": 15,
   "sec": "Caja"
  },
  {
   "id": "yordan5",
   "p": "yordan",
   "d": 5,
   "a": 11,
   "b": 15,
   "sec": "Caja"
  },
  {
   "id": "sandy0",
   "p": "sandy",
   "d": 0,
   "a": 11,
   "b": 15,
   "sec": "Caja"
  },
  {
   "id": "sandy1",
   "p": "sandy",
   "d": 1,
   "a": 11,
   "b": 15,
   "sec": "Caja"
  },
  {
   "id": "sandy2",
   "p": "sandy",
   "d": 2,
   "a": 11,
   "b": 15,
   "sec": "Caja"
  },
  {
   "id": "sandy5",
   "p": "sandy",
   "d": 5,
   "a": 10,
   "b": 14,
   "sec": "Caja"
  },
  {
   "id": "sandy6",
   "p": "sandy",
   "d": 6,
   "a": 10,
   "b": 14,
   "sec": "Caja"
  },
  {
   "id": "gema0",
   "p": "gema",
   "d": 0,
   "a": 11.5,
   "b": 15.5,
   "sec": "Caja"
  },
  {
   "id": "gema1",
   "p": "gema",
   "d": 1,
   "a": 11.5,
   "b": 15.5,
   "sec": "Caja"
  },
  {
   "id": "gema3",
   "p": "gema",
   "d": 3,
   "a": 11,
   "b": 15,
   "sec": "Caja"
  },
  {
   "id": "gema5",
   "p": "gema",
   "d": 5,
   "a": 12,
   "b": 16,
   "sec": "Caja"
  },
  {
   "id": "gema6",
   "p": "gema",
   "d": 6,
   "a": 11,
   "b": 15,
   "sec": "Caja"
  },
  {
   "id": "kenia0",
   "p": "kenia",
   "d": 0,
   "a": 17.5,
   "b": 21.5,
   "sec": "Caja"
  },
  {
   "id": "kenia1",
   "p": "kenia",
   "d": 1,
   "a": 17.5,
   "b": 21.5,
   "sec": "Caja"
  },
  {
   "id": "kenia3",
   "p": "kenia",
   "d": 3,
   "a": 10,
   "b": 14,
   "sec": "Caja"
  },
  {
   "id": "kenia4",
   "p": "kenia",
   "d": 4,
   "a": 10,
   "b": 14,
   "sec": "Caja"
  },
  {
   "id": "kenia6",
   "p": "kenia",
   "d": 6,
   "a": 16,
   "b": 20,
   "sec": "Caja"
  },
  {
   "id": "nailin0",
   "p": "nailin",
   "d": 0,
   "a": 16.5,
   "b": 20.5,
   "sec": "Caja"
  },
  {
   "id": "nailin1",
   "p": "nailin",
   "d": 1,
   "a": 16.5,
   "b": 20.5,
   "sec": "Caja"
  },
  {
   "id": "nailin2",
   "p": "nailin",
   "d": 2,
   "a": 15.5,
   "b": 19.5,
   "sec": "Caja"
  },
  {
   "id": "nailin3",
   "p": "nailin",
   "d": 3,
   "a": 13,
   "b": 17,
   "sec": "Caja"
  },
  {
   "id": "nailin4",
   "p": "nailin",
   "d": 4,
   "a": 12,
   "b": 16,
   "sec": "Caja"
  },
  {
   "id": "george2",
   "p": "george",
   "d": 2,
   "a": 17.5,
   "b": 21.5,
   "sec": "Caja"
  },
  {
   "id": "george3",
   "p": "george",
   "d": 3,
   "a": 14,
   "b": 22,
   "sec": "Caja"
  },
  {
   "id": "george4",
   "p": "george",
   "d": 4,
   "a": 15.5,
   "b": 19.5,
   "sec": "Caja"
  },
  {
   "id": "george6",
   "p": "george",
   "d": 6,
   "a": 16,
   "b": 20,
   "sec": "Caja"
  },
  {
   "id": "miguel2",
   "p": "miguel",
   "d": 2,
   "a": 12,
   "b": 16,
   "sec": "Caja"
  },
  {
   "id": "miguel5",
   "p": "miguel",
   "d": 5,
   "a": 13,
   "b": 21,
   "sec": "Caja"
  },
  {
   "id": "miguel6",
   "p": "miguel",
   "d": 6,
   "a": 12,
   "b": 20,
   "sec": "Caja"
  },
  {
   "id": "allan0",
   "p": "allan",
   "d": 0,
   "a": 15,
   "b": 23,
   "sec": "Caja"
  },
  {
   "id": "allan1",
   "p": "allan",
   "d": 1,
   "a": 15,
   "b": 23,
   "sec": "Caja"
  },
  {
   "id": "allan2",
   "p": "allan",
   "d": 2,
   "a": 11.5,
   "b": 15.5,
   "sec": "Caja"
  },
  {
   "id": "cesar3",
   "p": "cesar",
   "d": 3,
   "a": 16,
   "b": 22,
   "sec": "Caja"
  },
  {
   "id": "cesar4",
   "p": "cesar",
   "d": 4,
   "a": 12,
   "b": 16,
   "sec": "Caja"
  },
  {
   "id": "cesar5",
   "p": "cesar",
   "d": 5,
   "a": 14,
   "b": 22,
   "sec": "Caja"
  },
  {
   "id": "cesar6",
   "p": "cesar",
   "d": 6,
   "a": 13,
   "b": 21,
   "sec": "Caja"
  },
  {
   "id": "david4",
   "p": "david",
   "d": 4,
   "a": 19,
   "b": 23,
   "sec": "Caja"
  },
  {
   "id": "david5",
   "p": "david",
   "d": 5,
   "a": 15,
   "b": 23,
   "sec": "Caja"
  },
  {
   "id": "david6",
   "p": "david",
   "d": 6,
   "a": 13,
   "b": 21,
   "sec": "Caja"
  },
  {
   "id": "nuevo4",
   "p": "nuevo",
   "d": 4,
   "a": 16.5,
   "b": 20.5,
   "sec": "Caja"
  },
  {
   "id": "nuevo5",
   "p": "nuevo",
   "d": 5,
   "a": 12,
   "b": 20,
   "sec": "Caja"
  },
  {
   "id": "nuevo6",
   "p": "nuevo",
   "d": 6,
   "a": 12,
   "b": 20,
   "sec": "Caja"
  },
  {
   "id": "andrea0",
   "p": "andrea",
   "d": 0,
   "a": 12,
   "b": 16,
   "sec": "Anfitriona"
  },
  {
   "id": "andrea1",
   "p": "andrea",
   "d": 1,
   "a": 12,
   "b": 16,
   "sec": "Anfitriona"
  },
  {
   "id": "andrea2",
   "p": "andrea",
   "d": 2,
   "a": 12,
   "b": 16,
   "sec": "Anfitriona"
  },
  {
   "id": "andrea3",
   "p": "andrea",
   "d": 3,
   "a": 12,
   "b": 16,
   "sec": "Anfitriona"
  },
  {
   "id": "andrea6",
   "p": "andrea",
   "d": 6,
   "a": 12,
   "b": 16,
   "sec": "Anfitriona"
  },
  {
   "id": "karen0",
   "p": "karen",
   "d": 0,
   "a": 12,
   "b": 18,
   "sec": "Anfitriona"
  },
  {
   "id": "karen1",
   "p": "karen",
   "d": 1,
   "a": 12,
   "b": 18,
   "sec": "Anfitriona"
  },
  {
   "id": "karen4",
   "p": "karen",
   "d": 4,
   "a": 13,
   "b": 19,
   "sec": "Anfitriona"
  },
  {
   "id": "karen5",
   "p": "karen",
   "d": 5,
   "a": 13,
   "b": 19,
   "sec": "Anfitriona"
  },
  {
   "id": "karen6",
   "p": "karen",
   "d": 6,
   "a": 13,
   "b": 19,
   "sec": "Anfitriona"
  },
  {
   "id": "enrique0",
   "p": "enrique",
   "d": 0,
   "a": 8,
   "b": 16,
   "sec": "Cocina"
  },
  {
   "id": "enrique1",
   "p": "enrique",
   "d": 1,
   "a": 7,
   "b": 15,
   "sec": "Cocina"
  },
  {
   "id": "enrique4",
   "p": "enrique",
   "d": 4,
   "a": 15,
   "b": 23,
   "sec": "Cocina"
  },
  {
   "id": "enrique5",
   "p": "enrique",
   "d": 5,
   "a": 7,
   "b": 15,
   "sec": "Cocina"
  },
  {
   "id": "enrique6",
   "p": "enrique",
   "d": 6,
   "a": 9,
   "b": 17,
   "sec": "Cocina"
  },
  {
   "id": "ramiro2",
   "p": "ramiro",
   "d": 2,
   "a": 11,
   "b": 19,
   "sec": "Cocina"
  },
  {
   "id": "ramiro3",
   "p": "ramiro",
   "d": 3,
   "a": 11,
   "b": 19,
   "sec": "Cocina"
  },
  {
   "id": "ramiro4",
   "p": "ramiro",
   "d": 4,
   "a": 10,
   "b": 18,
   "sec": "Cocina"
  },
  {
   "id": "ramiro5",
   "p": "ramiro",
   "d": 5,
   "a": 15,
   "b": 23,
   "sec": "Cocina"
  },
  {
   "id": "ramiro6",
   "p": "ramiro",
   "d": 6,
   "a": 14,
   "b": 22,
   "sec": "Cocina"
  },
  {
   "id": "jorge0",
   "p": "jorge",
   "d": 0,
   "a": 11,
   "b": 19,
   "sec": "Cocina"
  },
  {
   "id": "jorge1",
   "p": "jorge",
   "d": 1,
   "a": 11,
   "b": 19,
   "sec": "Cocina"
  },
  {
   "id": "jorge2",
   "p": "jorge",
   "d": 2,
   "a": 7,
   "b": 15,
   "sec": "Cocina"
  },
  {
   "id": "jorge3",
   "p": "jorge",
   "d": 3,
   "a": 7,
   "b": 15,
   "sec": "Cocina"
  },
  {
   "id": "jorge4",
   "p": "jorge",
   "d": 4,
   "a": 7,
   "b": 15,
   "sec": "Cocina"
  },
  {
   "id": "anthony0",
   "p": "anthony",
   "d": 0,
   "a": 19,
   "b": 23,
   "sec": "Cocina"
  },
  {
   "id": "anthony1",
   "p": "anthony",
   "d": 1,
   "a": 19,
   "b": 23,
   "sec": "Cocina"
  },
  {
   "id": "anthony3",
   "p": "anthony",
   "d": 3,
   "a": 19,
   "b": 23,
   "sec": "Cocina"
  },
  {
   "id": "anthony6",
   "p": "anthony",
   "d": 6,
   "a": 10,
   "b": 14,
   "sec": "Cocina"
  },
  {
   "id": "freddy2",
   "p": "freddy",
   "d": 2,
   "a": 19,
   "b": 23,
   "sec": "Cocina"
  },
  {
   "id": "freddy5",
   "p": "freddy",
   "d": 5,
   "a": 7,
   "b": 15,
   "sec": "Cocina"
  },
  {
   "id": "freddy6",
   "p": "freddy",
   "d": 6,
   "a": 12,
   "b": 20,
   "sec": "Caja"
  },
  {
   "id": "adrian0",
   "p": "adrian",
   "d": 0,
   "a": 18.5,
   "b": 23.5,
   "sec": "Barra"
  },
  {
   "id": "adrian1",
   "p": "adrian",
   "d": 1,
   "a": 18.5,
   "b": 23.5,
   "sec": "Barra"
  },
  {
   "id": "adrian2",
   "p": "adrian",
   "d": 2,
   "a": 18.5,
   "b": 23.5,
   "sec": "Barra"
  },
  {
   "id": "adrian3",
   "p": "adrian",
   "d": 3,
   "a": 18.5,
   "b": 23.5,
   "sec": "Barra"
  },
  {
   "id": "andy4",
   "p": "andy",
   "d": 4,
   "a": 19,
   "b": 23,
   "sec": "Barra"
  },
  {
   "id": "andy5",
   "p": "andy",
   "d": 5,
   "a": 15,
   "b": 23,
   "sec": "Barra"
  },
  {
   "id": "andy6",
   "p": "andy",
   "d": 6,
   "a": 14,
   "b": 22,
   "sec": "Barra"
  },
  {
   "id": "joel4",
   "p": "joel",
   "d": 4,
   "a": 19,
   "b": 23,
   "sec": "Barra"
  },
  {
   "id": "joel5",
   "p": "joel",
   "d": 5,
   "a": 13,
   "b": 21,
   "sec": "Barra"
  },
  {
   "id": "joel6",
   "p": "joel",
   "d": 6,
   "a": 12,
   "b": 20,
   "sec": "Barra"
  },
  {
   "id": "jeison0",
   "p": "jeison",
   "d": 0,
   "a": 10,
   "b": 18,
   "sec": "Apoyo"
  },
  {
   "id": "jeison1",
   "p": "jeison",
   "d": 1,
   "a": 7,
   "b": 15,
   "sec": "Apoyo"
  },
  {
   "id": "jeison4",
   "p": "jeison",
   "d": 4,
   "a": 10,
   "b": 18,
   "sec": "Apoyo"
  },
  {
   "id": "jeison5",
   "p": "jeison",
   "d": 5,
   "a": 7,
   "b": 15,
   "sec": "Apoyo"
  },
  {
   "id": "jeison6",
   "p": "jeison",
   "d": 6,
   "a": 9,
   "b": 17,
   "sec": "Apoyo"
  }
 ],
 "sections": [
  {
   "name": "Caja",
   "min": 2,
   "a": 12,
   "b": 16,
   "days": [
    0,
    1,
    2,
    3,
    4,
    5,
    6
   ]
  },
  {
   "name": "Anfitriona",
   "min": 1,
   "a": 12,
   "b": 16,
   "days": [
    0,
    1,
    2,
    3,
    4,
    5,
    6
   ]
  },
  {
   "name": "Cocina",
   "min": 2,
   "a": 12,
   "b": 16,
   "days": [
    0,
    1,
    2,
    3,
    4,
    5,
    6
   ]
  },
  {
   "name": "Barra",
   "min": 1,
   "a": 12,
   "b": 16,
   "days": [
    0,
    1,
    2,
    3,
    4,
    5,
    6
   ]
  },
  {
   "name": "Apoyo",
   "min": 1,
   "a": 12,
   "b": 16,
   "days": [
    0,
    1,
    2,
    3,
    4,
    5,
    6
   ]
  },
  {
   "name": "Heladería",
   "min": 1,
   "a": 12,
   "b": 16,
   "days": [
    0,
    1,
    2,
    3,
    4,
    5,
    6
   ]
  }
 ],
 "classes": [],
 "requests": [],
 "rules": {
  "PT": {
   "minH": 20,
   "maxH": 20,
   "minD": 3,
   "maxD": 5,
   "lengths": [
    4,
    5,
    6,
    8
   ]
  },
  "75": {
   "minH": 30,
   "maxH": 30,
   "minD": 4,
   "maxD": 5,
   "lengths": [
    4,
    5,
    6,
    8
   ]
  },
  "FT": {
   "minH": 40,
   "maxH": 40,
   "minD": 5,
   "maxD": 5,
   "lengths": [
    8
   ]
  }
 }
}'; k jsonb; rid uuid;
begin
 perform pg_advisory_xact_lock(7301862);
 delete from tl.rooms where created_at < now()-interval '7 days';
 if (select count(*) from tl.rooms)>=2000 then raise exception 'La demo está llena'; end if;
 select jsonb_object_agg(p->>'id',gen_random_uuid()) into k from jsonb_array_elements(s->'people') p;
 k:=k||jsonb_build_object('admin',gen_random_uuid());
 insert into tl.rooms(keys,data) values(k,s) returning id into rid;
 return tl.view_state(s,k,'admin')||jsonb_build_object('room',rid,'key',k->>'admin');
end $$;
