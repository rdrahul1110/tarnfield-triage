-- Invented distances to the coast for the nine unusual sample files. Close to the coast only matters within 10 miles.
insert into public.coast_distance (address, zip, miles) values
 ('52 College Avenue','30605',200),('41 Alder St','45402',480),('908 Linden Ave','45505',470),('1200 Commerce Pkwy, Unit A','37914',310),('1200 Commerce Parkway Unit B','37914',310),('1200 Commerce Pkwy Suite C','37914',310),
 ('77 Court St','17101',110),('12 Mill Rd','44308',400),('350 Station Ave','44702',390),('600 Foundry Ln','19601',90),('220 Church Ave','24011',220),('15 Court Sq','22902',130),('5 Ferry St','37402',330),('88 Capitol Way','43215',440)
on conflict do nothing;
