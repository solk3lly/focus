// A topic row is [stable slug, Indonesian title, English title, optional local prerequisites].
// Stages follow the four tiers in docs/roadmap-odd-subject.md.
export const roadmapDefinitions = [
  ['math', 'Matematika', 'Mathematics', [
    [
      ['numbers', 'Bilangan, operasi, dan estimasi', 'Numbers, operations, and estimation'],
      ['ratios', 'Pecahan, rasio, persen, dan satuan', 'Fractions, ratios, percentages, and units'],
      ['measurement', 'Pola, bangun dasar, pengukuran, dan tabel', 'Patterns, shapes, measurement, and tables'],
    ], [
      ['sets', 'Himpunan', 'Sets'],
      ['algebra', 'Aljabar, persamaan, dan pertidaksamaan', 'Algebra, equations, and inequalities'],
      ['functions', 'Fungsi, grafik, barisan, dan pemodelan', 'Functions, graphs, sequences, and modelling', ['algebra']],
      ['geometry', 'Geometri koordinat, kesebangunan, dan trigonometri', 'Coordinate geometry, similarity, and trigonometry'],
      ['counting', 'Kombinatorika dan peluang', 'Combinatorics and probability'],
      ['statistics', 'Statistika deskriptif', 'Descriptive statistics'],
    ], [
      ['proofs', 'Logika, teknik pembuktian, relasi, dan graf', 'Logic, proof techniques, relations, and graphs'],
      ['linear', 'Vektor, matriks, dan aljabar linear', 'Vectors, matrices, and linear algebra', ['algebra']],
      ['complex', 'Bilangan kompleks', 'Complex numbers'],
      ['calculus', 'Limit, turunan, dan integral', 'Limits, derivatives, and integrals', ['functions']],
      ['multivariable', 'Kalkulus multivariabel dan persamaan diferensial', 'Multivariable calculus and differential equations', ['calculus']],
      ['numerical', 'Metode numerik dan analisis galat', 'Numerical methods and error analysis'],
    ], [
      ['analysis', 'Analisis real dan kompleks', 'Real and complex analysis', ['proofs', 'calculus']],
      ['abstract', 'Aljabar abstrak dan teori bilangan', 'Abstract algebra and number theory', ['proofs']],
      ['topology', 'Geometri dan topologi', 'Geometry and topology', ['proofs']],
      ['advanced-discrete', 'Matematika diskret lanjutan dan peluang matematis', 'Advanced discrete mathematics and mathematical probability', ['proofs', 'counting']],
      ['optimisation', 'Optimisasi dan pemodelan matematis', 'Optimisation and mathematical modelling', ['functions']],
    ],
  ]],
  ['statistics', 'Statistika', 'Statistics', [
    [
      ['questions', 'Pertanyaan statistik, variabel, sampel, dan populasi', 'Statistical questions, variables, samples, and populations'],
      ['summaries', 'Tabel, grafik, ukuran pemusatan, penyebaran, dan pencilan', 'Tables, graphs, centre, spread, and outliers'],
    ], [
      ['sampling', 'Desain sampel, eksperimen, dan bias', 'Sampling, experiment design, and bias'],
      ['probability', 'Peluang bersyarat dan distribusi', 'Conditional probability and distributions'],
      ['inference', 'Variasi sampel, interval kepercayaan, dan uji hipotesis', 'Sampling variability, confidence intervals, and hypothesis tests', ['sampling', 'probability']],
      ['regression', 'Korelasi dan regresi sederhana', 'Correlation and simple regression'],
    ], [
      ['models', 'Estimasi, model multivariabel, dan diagnostik', 'Estimation, multivariable models, and diagnostics', ['regression']],
      ['effects', 'Ukuran efek dan perbandingan berganda', 'Effect sizes and multiple comparisons'],
      ['resampling', 'Metode nonparametrik, simulasi, dan resampling', 'Nonparametric methods, simulation, and resampling'],
    ], [
      ['bayes', 'Inferensi Bayes dan statistika matematis', 'Bayesian inference and mathematical statistics', ['probability']],
      ['surveys', 'Desain survei', 'Survey design', ['sampling']],
      ['temporal-spatial', 'Deret waktu dan statistika spasial', 'Time series and spatial statistics'],
      ['causal', 'Inferensi kausal', 'Causal inference', ['sampling']],
    ],
  ]],
  ['computer-science', 'Ilmu Komputer', 'Computer Science', [
    [
      ['problems', 'Dekomposisi masalah dan representasi data', 'Problem decomposition and data representation'],
      ['programming', 'Tipe, kondisi, pengulangan, fungsi, dan debugging', 'Types, branches, loops, functions, and debugging'],
    ], [
      ['algorithms', 'Struktur data, algoritma, dan kompleksitas', 'Data structures, algorithms, and complexity', ['programming']],
      ['relational', 'Basis data relasional dan SQL', 'Relational databases and SQL'],
      ['computer', 'Organisasi komputer dan jejaring', 'Computer organisation and networking'],
      ['maintenance', 'Git dan pengujian perangkat lunak', 'Git and software testing', ['programming']],
      ['web', 'Pemrograman web, aksesibilitas, dan tata letak responsif', 'Web programming, accessibility, and responsive layout'],
    ], [
      ['systems', 'Sistem operasi, konkurensi, dan sistem terdistribusi', 'Operating systems, concurrency, and distributed systems', ['computer']],
      ['languages', 'Bahasa pemrograman dan rekayasa perangkat lunak', 'Programming languages and software engineering', ['programming']],
      ['interaction', 'Interaksi manusia–komputer dan keamanan defensif', 'Human–computer interaction and defensive security'],
      ['ai', 'Fondasi kecerdasan buatan', 'Foundations of artificial intelligence', ['algorithms']],
    ], [
      ['theory', 'Teori komputasi', 'Theory of computation', ['algorithms']],
      ['architecture', 'Arsitektur, sistem tertanam, dan komputasi paralel', 'Architecture, embedded systems, and parallel computing', ['computer']],
      ['information', 'Basis data lanjutan dan sistem informasi', 'Advanced databases and information systems', ['relational']],
      ['specialisations', 'Rekayasa perangkat lunak dan kecerdasan buatan lanjutan', 'Advanced software engineering and artificial intelligence'],
    ],
  ]],
  ['data-science', 'Sains Data', 'Data Science', [
    [
      ['questions', 'Pertanyaan analitis dan asal data', 'Analytical questions and data provenance'],
      ['spreadsheets', 'Tabel, tipe data, spreadsheet, dan visualisasi dasar', 'Tables, data types, spreadsheets, and basic visualisation'],
    ], [
      ['preparation', 'Impor, pembersihan, penggabungan, dan agregasi', 'Importing, cleaning, joining, and aggregating data'],
      ['workflow', 'Analisis dengan spreadsheet, SQL, atau kode', 'Analysis with spreadsheets, SQL, or code', ['preparation']],
      ['repeatability', 'Dokumentasi dan analisis yang dapat diulang', 'Documentation and reproducible analysis'],
    ], [
      ['validation', 'Garis dasar, fitur, dan pemisahan data latih dan uji', 'Baselines, features, and train–test splits'],
      ['models', 'Regresi, klasifikasi, dan pengelompokan', 'Regression, classification, and clustering'],
      ['evaluation', 'Evaluasi, kebocoran data, dan bias model', 'Evaluation, data leakage, and model bias', ['validation']],
    ], [
      ['machine-learning', 'Pembelajaran mesin', 'Machine learning', ['models', 'evaluation']],
      ['data-engineering', 'Rekayasa data', 'Data engineering', ['preparation']],
      ['applications', 'Deret waktu, pemodelan spasial, dan ilmu sosial komputasional', 'Time series, spatial modelling, and computational social science'],
    ],
  ]],
  ['engineering', 'Rekayasa', 'Engineering', [
    [
      ['measurements', 'Satuan, pengukuran, dan model', 'Units, measurement, and models'],
      ['requirements', 'Kebutuhan pengguna, kriteria, dan kendala', 'User needs, criteria, and constraints'],
    ], [
      ['foundations', 'Gaya, energi, material, dan rangkaian', 'Forces, energy, materials, and circuits'],
      ['design', 'Representasi teknis, komputasi, prototipe, dan pengujian', 'Technical representation, computation, prototyping, and testing', ['requirements']],
    ], [
      ['systems', 'Sistem dinamis dan kendali', 'Dynamic systems and control'],
      ['transport', 'Perpindahan energi dan aliran fluida', 'Energy transfer and fluid flow'],
      ['verification', 'Keandalan, verifikasi, ketidakpastian, dan daur hidup', 'Reliability, verification, uncertainty, and life cycle', ['design']],
    ], [
      ['mechanical-electrical', 'Rekayasa mekanik dan listrik', 'Mechanical and electrical engineering'],
      ['civil-materials', 'Rekayasa sipil dan material', 'Civil and materials engineering'],
      ['industrial-environmental', 'Rekayasa industri dan lingkungan', 'Industrial and environmental engineering'],
    ],
  ]],
  ['physics', 'Fisika', 'Physics', [
    [
      ['measurement', 'Besaran, satuan, estimasi, dan ketidakpastian', 'Quantities, units, estimation, and uncertainty'],
      ['vectors', 'Vektor dan grafik gerak', 'Vectors and motion graphs'],
    ], [
      ['mechanics', 'Kinematika, dinamika, energi, momentum, dan rotasi', 'Kinematics, dynamics, energy, momentum, and rotation'],
      ['fluids-heat', 'Fluida dan kalor', 'Fluids and heat'],
      ['waves-optics', 'Osilasi, gelombang, dan optika', 'Oscillations, waves, and optics'],
      ['electricity', 'Listrik, magnet, dan rangkaian arus searah', 'Electricity, magnetism, and DC circuits'],
      ['modern-intro', 'Pengantar fisika modern', 'Introduction to modern physics'],
    ], [
      ['calculus-mechanics', 'Mekanika berbasis kalkulus', 'Calculus-based mechanics', ['mechanics']],
      ['fields-thermal', 'Elektromagnetisme dan termodinamika', 'Electromagnetism and thermodynamics'],
      ['modern', 'Relativitas khusus dan mekanika kuantum dasar', 'Special relativity and introductory quantum mechanics', ['modern-intro']],
      ['experiments', 'Eksperimen dan simulasi numerik', 'Experiments and numerical simulation'],
    ], [
      ['condensed', 'Fisika benda terkondensasi dan optika', 'Condensed matter physics and optics'],
      ['computational', 'Fisika komputasi', 'Computational physics', ['experiments']],
      ['particle-astro', 'Fisika partikel konseptual dan astrofisika', 'Conceptual particle physics and astrophysics'],
    ],
  ]],
  ['chemistry', 'Kimia', 'Chemistry', [
    [
      ['matter', 'Zat, campuran, model partikel, dan pengukuran', 'Matter, mixtures, particle models, and measurement'],
      ['atoms', 'Atom, ion, simbol, dan tabel periodik', 'Atoms, ions, symbols, and the periodic table'],
    ], [
      ['bonding', 'Ikatan dan bentuk molekul', 'Bonding and molecular shape'],
      ['stoichiometry', 'Mol, penyetaraan, dan stoikiometri', 'Moles, balancing equations, and stoichiometry'],
      ['solutions', 'Gas dan larutan', 'Gases and solutions'],
      ['reactions', 'Energi reaksi, kinetika, kesetimbangan, asam–basa, dan redoks', 'Reaction energy, kinetics, equilibrium, acids and bases, and redox'],
    ], [
      ['physical', 'Termodinamika kimia dan struktur elektronik', 'Chemical thermodynamics and electronic structure'],
      ['organic', 'Stereokimia dan konsep mekanisme organik', 'Stereochemistry and concepts of organic mechanisms'],
      ['analysis', 'Analisis instrumen, kimia anorganik, dan biomolekul', 'Instrumental analysis, inorganic chemistry, and biomolecules'],
    ], [
      ['core-branches', 'Kimia analitik, fisik, organik, dan anorganik', 'Analytical, physical, organic, and inorganic chemistry'],
      ['applied-branches', 'Biokimia konseptual, material, dan lingkungan', 'Conceptual biochemistry, materials, and environmental chemistry'],
    ],
  ]],
  ['biology', 'Biologi', 'Biology', [
    [
      ['life', 'Ciri kehidupan, klasifikasi, dan skala organisasi', 'Characteristics of life, classification, and levels of organisation'],
      ['cell', 'Struktur sel, observasi, dan pembacaan diagram', 'Cell structure, observation, and diagram interpretation'],
    ], [
      ['energy', 'Membran dan energi sel', 'Membranes and cellular energy', ['cell']],
      ['inheritance', 'Pembelahan, pewarisan sifat, dan informasi genetik', 'Cell division, inheritance, and genetic information', ['cell']],
      ['evolution', 'Evolusi dan keanekaragaman hayati', 'Evolution and biodiversity'],
      ['organisms', 'Bentuk dan fungsi organisme', 'Organism form and function'],
      ['ecology', 'Populasi, interaksi spesies, dan ekosistem', 'Populations, species interactions, and ecosystems'],
    ], [
      ['regulation', 'Regulasi, komunikasi, dan perkembangan sel secara konseptual', 'Conceptual cell regulation, signalling, and development'],
      ['physiology', 'Fisiologi tumbuhan dan hewan', 'Plant and animal physiology', ['organisms']],
      ['populations', 'Genetika populasi, dinamika komunitas, dan analisis data', 'Population genetics, community dynamics, and data analysis'],
    ], [
      ['molecular', 'Biologi sel dan molekuler konseptual', 'Conceptual cell and molecular biology'],
      ['organismal', 'Fisiologi, botani, dan zoologi', 'Physiology, botany, and zoology'],
      ['conservation', 'Evolusi, ekologi, dan konservasi', 'Evolution, ecology, and conservation', ['ecology']],
    ],
  ]],
  ['earth-science', 'Ilmu Bumi', 'Earth Science', [
    [
      ['earth-systems', 'Sistem Bumi, waktu geologi, dan bahan penyusun', 'Earth systems, geologic time, and Earth materials'],
      ['maps', 'Peta, skala, dan penampang', 'Maps, scale, and cross-sections'],
    ], [
      ['rocks', 'Mineral, batuan, pelapukan, dan sedimentasi', 'Minerals, rocks, weathering, and sedimentation'],
      ['tectonics', 'Tektonik, gempa, dan vulkanisme', 'Tectonics, earthquakes, and volcanism'],
      ['cycles', 'Air tanah, atmosfer, laut, dan siklus materi', 'Groundwater, atmosphere, oceans, and matter cycles'],
    ], [
      ['stratigraphy', 'Stratigrafi, penanggalan, dan geomorfologi', 'Stratigraphy, dating, and geomorphology', ['rocks']],
      ['geophysics', 'Geofisika dan penginderaan jauh', 'Geophysics and remote sensing'],
      ['circulation', 'Hidrologi serta sirkulasi atmosfer dan samudra', 'Hydrology and atmospheric and ocean circulation', ['cycles']],
    ], [
      ['solid-earth', 'Geologi, geofisika, dan ilmu planet', 'Geology, geophysics, and planetary science'],
      ['fluid-earth', 'Meteorologi, oseanografi, dan hidrologi', 'Meteorology, oceanography, and hydrology'],
    ],
  ]],
  ['environmental-science', 'Ilmu Lingkungan', 'Environmental Science', [
    [
      ['systems', 'Hubungan air, tanah, udara, dan organisme', 'Interactions among water, soil, air, and organisms'],
      ['boundary', 'Stok, aliran, satuan, dan batas sistem', 'Stocks, flows, units, and system boundaries'],
    ], [
      ['land-energy', 'Energi, siklus materi, dan penggunaan lahan', 'Energy, matter cycles, and land use'],
      ['biodiversity', 'Biodiversitas, sumber daya, dan polusi', 'Biodiversity, resources, and pollution'],
      ['climate', 'Cuaca, iklim, dan dampak kegiatan manusia', 'Weather, climate, and impacts of human activity'],
    ], [
      ['monitoring', 'Pemantauan, anomali, tren, dan indikator', 'Monitoring, anomalies, trends, and indicators'],
      ['risk', 'Risiko, kerentanan, mitigasi, dan adaptasi', 'Risk, vulnerability, mitigation, and adaptation'],
      ['assessment', 'Penilaian dampak dan daur hidup', 'Impact and life-cycle assessment', ['boundary']],
    ], [
      ['climate-energy', 'Sains iklim dan keberlanjutan energi', 'Climate science and energy sustainability', ['climate']],
      ['land-water', 'Konservasi terapan dan pengelolaan air serta lahan', 'Applied conservation and water and land management'],
      ['food-systems', 'Analisis sistem pangan', 'Food systems analysis'],
    ],
  ]],
  ['astronomy', 'Astronomi', 'Astronomy', [
    [
      ['scales', 'Skala ruang, waktu, dan gerak semu langit', 'Scales of space and time and apparent motion of the sky'],
      ['observations', 'Fase Bulan, musim, dan pencatatan pengamatan', 'Moon phases, seasons, and observation records'],
    ], [
      ['orbits', 'Tata surya, orbit, dan gravitasi', 'Solar system, orbits, and gravity'],
      ['light', 'Cahaya, spektrum, dan teleskop', 'Light, spectra, and telescopes'],
      ['universe', 'Bintang, galaksi, dan struktur alam semesta', 'Stars, galaxies, and the structure of the universe'],
    ], [
      ['distances', 'Paralaks, jarak, dan data astronomi', 'Parallax, distances, and astronomical data'],
      ['stellar', 'Evolusi bintang dan populasi galaksi', 'Stellar evolution and galaxy populations', ['universe']],
      ['expansion', 'Eksoplanet dan ekspansi alam semesta', 'Exoplanets and expansion of the universe'],
    ], [
      ['methods', 'Astronomi observasi dan komputasional', 'Observational and computational astronomy'],
      ['branches', 'Ilmu planet, astronomi bintang dan galaksi, serta kosmologi', 'Planetary science, stellar and galactic astronomy, and cosmology'],
    ],
  ]],
  ['world-history', 'Sejarah Dunia', 'World History', [
    [
      ['time', 'Kronologi, periodisasi, dan peta sejarah', 'Chronology, periodisation, and historical maps'],
      ['sources', 'Sumber, bukti, dan konteks sejarah', 'Historical sources, evidence, and context'],
    ], [
      ['early', 'Masyarakat awal, pertanian, dan kota', 'Early societies, agriculture, and cities'],
      ['exchange', 'Negara, migrasi, perdagangan, dan pertukaran lintas wilayah', 'States, migration, trade, and cross-regional exchange'],
      ['transformations', 'Kolonialisme, industrialisasi, dan revolusi', 'Colonialism, industrialisation, and revolutions'],
      ['modern', 'Perang dunia, dekolonisasi, dan globalisasi', 'World wars, decolonisation, and globalisation'],
    ], [
      ['change', 'Sebab-akibat, perubahan, dan kesinambungan', 'Causation, change, and continuity', ['sources']],
      ['interpretation', 'Kritik sumber, perbandingan, dan historiografi', 'Source criticism, comparison, and historiography', ['sources']],
    ], [
      ['society-economy', 'Sejarah sosial dan ekonomi', 'Social and economic history'],
      ['environment-technology', 'Sejarah lingkungan dan teknologi', 'Environmental and technological history'],
      ['regions', 'Sejarah kawasan dan hubungan lintas kawasan', 'Regional and interregional history'],
    ],
  ]],
  ['geography', 'Geografi', 'Geography', [
    [
      ['place', 'Lokasi, tempat, wilayah, dan manusia–lingkungan', 'Location, place, region, and human–environment relations'],
      ['mapping', 'Peta, arah, skala, dan koordinat', 'Maps, direction, scale, and coordinates'],
    ], [
      ['physical', 'Bentang alam, distribusi iklim, dan bioma', 'Landforms and the distribution of climates and biomes'],
      ['population', 'Distribusi penduduk, migrasi, dan urbanisasi', 'Population distribution, migration, and urbanisation'],
      ['networks', 'Permukiman, sumber daya, perdagangan, dan konektivitas', 'Settlements, resources, trade, and connectivity'],
    ], [
      ['gis', 'GIS, penginderaan jauh, vektor, dan raster', 'GIS, remote sensing, vector data, and rasters', ['mapping']],
      ['spatial-comparison', 'Proyeksi peta, jaringan, skala, dan perbandingan wilayah', 'Projections, networks, scale, and regional comparison', ['mapping']],
    ], [
      ['human', 'Geografi manusia, ekonomi, dan perkotaan', 'Human, economic, and urban geography'],
      ['geo-info', 'Geografi fisik dan sains informasi geografis', 'Physical geography and geographic information science'],
    ],
  ]],
  ['sociology', 'Sosiologi', 'Sociology', [
    [
      ['norms', 'Norma, peran, kelompok, dan sosialisasi', 'Norms, roles, groups, and socialisation'],
      ['structures', 'Budaya, individu, dan struktur sosial', 'Culture, individuals, and social structure'],
    ], [
      ['theory', 'Teori dan institusi sosiologi', 'Sociological theories and institutions'],
      ['institutions', 'Keluarga, pendidikan, dan kerja', 'Family, education, and work'],
      ['inequality', 'Ketimpangan, stratifikasi, dan perubahan sosial', 'Inequality, stratification, and social change'],
      ['methods', 'Survei dan observasi sosial', 'Social surveys and observation'],
    ], [
      ['mobility', 'Mobilitas, jejaring, dan interaksi antarkelompok', 'Mobility, networks, and intergroup interaction'],
      ['comparison', 'Perbandingan organisasi dan institusi', 'Comparative analysis of organisations and institutions'],
      ['analysis', 'Analisis sosial kuantitatif dan kualitatif', 'Quantitative and qualitative social analysis', ['methods']],
    ], [
      ['institutions-branches', 'Sosiologi pendidikan, kerja, organisasi, dan keluarga', 'Sociology of education, work, organisations, and family'],
      ['change-branches', 'Sosiologi perkotaan, ketimpangan, dan gerakan sosial', 'Urban sociology, inequality, and social movements'],
    ],
  ]],
  ['anthropology', 'Antropologi', 'Anthropology', [
    [
      ['cultures', 'Budaya, keragaman manusia, dan konteks', 'Culture, human diversity, and context'],
      ['kinship', 'Kekerabatan dan sudut pandang pengamat', 'Kinship and the observer’s perspective'],
    ], [
      ['social', 'Organisasi sosial, pertukaran, dan kehidupan material', 'Social organisation, exchange, and material life'],
      ['variation', 'Ritual, migrasi, adaptasi, dan evolusi manusia', 'Ritual, migration, adaptation, and human evolution'],
      ['methods', 'Pengantar etnografi dan arkeologi', 'Introduction to ethnography and archaeology'],
    ], [
      ['comparison', 'Perbandingan lintas masyarakat dan analisis bukti', 'Cross-cultural comparison and evidence analysis'],
      ['ethics', 'Konteks temuan, etika, dan refleksivitas', 'Context of findings, ethics, and reflexivity', ['methods']],
    ], [
      ['cultural', 'Antropologi sosial dan budaya serta penerapannya', 'Social and cultural anthropology and its applications'],
      ['biological', 'Antropologi biologis dan arkeologi', 'Biological anthropology and archaeology'],
    ],
  ]],
  ['psychology', 'Psikologi', 'Psychology', [
    [
      ['mind', 'Perilaku dan proses mental', 'Behaviour and mental processes'],
      ['claims', 'Observasi, pengukuran, dan pembacaan klaim', 'Observation, measurement, and evaluating claims'],
    ], [
      ['perception', 'Dasar biologis perilaku, persepsi, dan perhatian', 'Biological bases of behaviour, perception, and attention'],
      ['cognition', 'Pembelajaran, ingatan, dan perkembangan', 'Learning, memory, and development'],
      ['social', 'Emosi, motivasi, kepribadian, dan psikologi sosial', 'Emotion, motivation, personality, and social psychology'],
    ], [
      ['validity', 'Desain studi, pengukuran, validitas, dan reliabilitas', 'Study design, measurement, validity, and reliability', ['claims']],
      ['replication', 'Konteks budaya, analisis eksperimen, dan replikasi', 'Cultural context, experiment analysis, and replication'],
    ], [
      ['individual', 'Psikologi kognitif dan perkembangan', 'Cognitive and developmental psychology'],
      ['social-applied', 'Psikologi sosial, pendidikan, dan organisasi', 'Social, educational, and organisational psychology'],
      ['measurement', 'Pengukuran psikologis', 'Psychological measurement', ['validity']],
    ],
  ]],
  ['economics', 'Ekonomi', 'Economics', [
    [
      ['choices', 'Kelangkaan, pilihan, insentif, dan biaya peluang', 'Scarcity, choice, incentives, and opportunity cost'],
      ['graphs', 'Persentase, perubahan, dan grafik ekonomi', 'Percentages, change, and economic graphs'],
    ], [
      ['micro', 'Permintaan, penawaran, elastisitas, dan persaingan', 'Demand, supply, elasticity, and competition'],
      ['welfare', 'Kesejahteraan dan eksternalitas', 'Welfare and externalities', ['micro']],
      ['macro', 'Output, inflasi, kerja, pertumbuhan, dan siklus', 'Output, inflation, employment, growth, and cycles'],
      ['policy', 'Pengantar kebijakan ekonomi', 'Introduction to economic policy'],
    ], [
      ['international', 'Perdagangan, uang, dan perbankan', 'Trade, money, and banking'],
      ['public', 'Distribusi pendapatan, ekonomi publik, dan strategi', 'Income distribution, public economics, and strategy'],
      ['econometrics', 'Ekonometrika pengantar', 'Introductory econometrics'],
    ], [
      ['development-labour', 'Ekonomi pembangunan, tenaga kerja, dan perilaku', 'Development, labour, and behavioural economics'],
      ['applied', 'Ekonomi internasional, lingkungan, dan publik', 'International, environmental, and public economics'],
    ],
  ]],
  ['political-science', 'Ilmu Politik', 'Political Science', [
    [
      ['power', 'Kekuasaan, otoritas, dan legitimasi', 'Power, authority, and legitimacy'],
      ['collective', 'Tindakan kolektif dan institusi pemerintahan', 'Collective action and governing institutions'],
    ], [
      ['systems', 'Sistem politik, representasi, dan partisipasi', 'Political systems, representation, and participation'],
      ['elections', 'Pemilu, partai, dan perilaku pemilih', 'Elections, parties, and voter behaviour'],
      ['policy', 'Kebijakan publik dan hubungan internasional', 'Public policy and international relations'],
    ], [
      ['comparison', 'Metode perbandingan, institusi, dan perilaku politik', 'Comparative methods, institutions, and political behaviour'],
      ['governance', 'Ekonomi politik, tata kelola, dan evaluasi kebijakan', 'Political economy, governance, and policy evaluation'],
    ], [
      ['comparative', 'Politik komparatif dan teori politik', 'Comparative politics and political theory'],
      ['international-public', 'Hubungan internasional dan administrasi publik', 'International relations and public administration'],
    ],
  ]],
  ['demography', 'Demografi', 'Demography', [
    [
      ['enumeration', 'Definisi penduduk, sensus, dan survei', 'Population definitions, censuses, and surveys'],
      ['rates', 'Umur, proporsi, rasio, laju, dan pembagi', 'Age, proportions, ratios, rates, and denominators'],
    ], [
      ['components', 'Kelahiran, kematian, dan migrasi', 'Births, deaths, and migration'],
      ['transitions', 'Piramida, transisi, dan keterbandingan indikator', 'Population pyramids, transitions, and indicator comparability', ['rates']],
    ], [
      ['cohorts', 'Kohor, tabel hayat, dan standardisasi umur', 'Cohorts, life tables, and age standardisation'],
      ['projections', 'Estimasi, proyeksi komponen kohor, dan mutu data', 'Estimates, cohort-component projections, and data quality', ['components']],
    ], [
      ['mobility', 'Migrasi, penuaan, dan kependudukan perkotaan', 'Migration, ageing, and urban populations'],
      ['scenarios', 'Skenario dan proyeksi penduduk', 'Population scenarios and projections', ['projections']],
    ],
  ]],
  ['accounting', 'Akuntansi', 'Accounting', [
    [
      ['elements', 'Entitas, aset, liabilitas, dan ekuitas', 'Entities, assets, liabilities, and equity'],
      ['equation', 'Transaksi, pendapatan, beban, dan persamaan akuntansi', 'Transactions, revenues, expenses, and the accounting equation'],
    ], [
      ['recording', 'Pencatatan berpasangan, jurnal, dan buku besar', 'Double-entry bookkeeping, journals, and ledgers'],
      ['statements', 'Neraca saldo, akrual, laporan keuangan, dan arus kas', 'Trial balance, accruals, financial statements, and cash flow', ['recording']],
    ], [
      ['reporting', 'Pelaporan, pengendalian internal, dan analisis laporan', 'Reporting, internal controls, and financial statement analysis', ['statements']],
      ['costs', 'Persediaan, biaya, anggaran, dan rekonsiliasi', 'Inventory, costs, budgeting, and reconciliation'],
    ], [
      ['financial', 'Akuntansi keuangan dan audit berbasis bukti', 'Financial accounting and evidence-based auditing'],
      ['managerial', 'Akuntansi manajerial dan biaya', 'Managerial and cost accounting'],
    ],
  ]],
  ['management', 'Manajemen', 'Management', [
    [
      ['organisations', 'Tujuan, peran, sumber daya, dan koordinasi', 'Goals, roles, resources, and coordination'],
      ['decisions', 'Keputusan dan ukuran hasil', 'Decisions and outcome measures'],
    ], [
      ['planning', 'Perencanaan, struktur, dan perilaku organisasi', 'Planning, structure, and organisational behaviour'],
      ['people', 'Kerja tim dan kepemimpinan', 'Teamwork and leadership'],
      ['operations', 'Operasi, pemasaran pengantar, dan pengukuran kinerja', 'Operations, introductory marketing, and performance measurement'],
    ], [
      ['strategy', 'Strategi, kapasitas, dan rantai pasok', 'Strategy, capacity, and supply chains'],
      ['projects', 'Proyek, mutu, perubahan, dan analisis keputusan', 'Projects, quality, change, and decision analysis'],
    ], [
      ['operations-projects', 'Manajemen operasi dan proyek', 'Operations and project management'],
      ['people-strategy', 'Sumber daya manusia dan strategi', 'Human resources and strategy'],
      ['public-enterprise', 'Organisasi publik dan kewirausahaan', 'Public organisations and entrepreneurship'],
    ],
  ]],
  ['philosophy', 'Filsafat', 'Philosophy', [
    [
      ['questions', 'Pertanyaan filosofis, klaim, dan alasan', 'Philosophical questions, claims, and reasons'],
      ['arguments', 'Premis, kesimpulan, dan konstruksi argumen', 'Premises, conclusions, and argument construction'],
    ], [
      ['knowledge', 'Logika argumen dan epistemologi', 'Logic of argument and epistemology'],
      ['ethics', 'Metafisika, etika, dan filsafat sains', 'Metaphysics, ethics, and philosophy of science'],
    ], [
      ['analysis', 'Analisis konsep, eksperimen pikiran, dan kontracontoh', 'Conceptual analysis, thought experiments, and counterexamples'],
      ['comparison', 'Konsistensi, perbandingan teori, dan evaluasi keberatan', 'Consistency, theory comparison, and evaluation of objections', ['arguments']],
    ], [
      ['epistemology', 'Epistemologi, etika, dan filsafat sains', 'Epistemology, ethics, and philosophy of science'],
      ['mind-logic', 'Filsafat pikiran, metafisika, dan logika filosofis', 'Philosophy of mind, metaphysics, and philosophical logic'],
    ],
  ]],
  ['research-methods', 'Metodologi Penelitian', 'Research Methods', [
    [
      ['questions', 'Pertanyaan, klaim, dan bukti', 'Questions, claims, and evidence'],
      ['sources', 'Sumber primer, sumber sekunder, dan pencatatan', 'Primary sources, secondary sources, and record keeping'],
    ], [
      ['design', 'Operasionalisasi, observasi, dan eksperimen', 'Operationalisation, observation, and experiments'],
      ['collecting', 'Sampel, studi kasus, dan pengumpulan data kualitatif', 'Samples, case studies, and qualitative data collection'],
      ['validity', 'Validitas, bias, dan etika penelitian', 'Validity, bias, and research ethics'],
    ], [
      ['triangulation', 'Pengukuran, triangulasi, dan keterulangan analisis', 'Measurement, triangulation, and reproducible analysis'],
      ['synthesis', 'Metode campuran, sintesis, dan generalisasi', 'Mixed methods, synthesis, and generalisation'],
    ], [
      ['quant-qual', 'Metodologi kuantitatif dan kualitatif', 'Quantitative and qualitative methodology'],
      ['comparative', 'Metodologi komparatif, historis, dan sintesis bukti', 'Comparative and historical methodology and evidence synthesis'],
    ],
  ]],
];
