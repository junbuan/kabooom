import type { Doc } from './types';

/**
 * Notis Privasi: the privacy notice (privacy-en.ts) in Bahasa Malaysia, which the Personal Data Protection Act 2010 asks for alongside
 * English. It says the same things in the same order, with the same ids, and tests/unit/docs.test.ts checks that it keeps doing so. The
 * app's own buttons and labels are in English, so they are named in English here, in quotes. This translation should be read by a
 * native speaker and a lawyer before it goes live.
 */
export const PRIVACY_MS: Doc = {
  lang: 'ms',
  title: 'Notis Privasi',
  updated: '23 Disember 2026',
  intro: [
    { p: 'Kabooom ialah aplikasi percuma, dibuat dan dikendalikan oleh Jun, yang membantu rakan-rakan merancang aktiviti keluar, membahagi bil dan menyelesaikan bayaran. Halaman ini menerangkan maklumat peribadi yang disimpan Kabooom, sebabnya, siapa yang boleh melihatnya, dengan siapa ia dikongsi, dan cara untuk melihat, membetulkan atau memadamkannya. Ia mengikut Akta Perlindungan Data Peribadi 2010 (PDPA) Malaysia.' },
    { ul: [
      'Kabooom menyimpan apa yang diperlukan untuk menjalankan acara dan bil anda, dan tiada yang lain.',
      'Ia tidak menjual maklumat anda, tidak menunjukkan iklan dan tidak menggunakan penjejak.',
      'Apabila anda menambah **gambar resit**, ia dihantar kepada Google Gemini untuk dibaca. Pada peringkat percuma Google, Google mungkin menggunakannya untuk menambah baik produknya, jadi **jangan ambil gambar apa-apa yang peribadi**. [Maklumat lanjut tentang gambar resit](#receipts).',
      'Anda boleh memadamkan akaun anda pada bila-bila masa, di halaman Account.',
    ] },
  ],
  sections: [
    {
      id: 'who',
      heading: 'Siapa yang bertanggungjawab',
      blocks: [
        { p: 'Kabooom dibuat dan dikendalikan oleh Jun, di Malaysia. Di bawah PDPA, Jun ialah "pengguna data": pihak yang menentukan apa yang dilakukan dengan maklumat anda. Untuk menghubungi Jun tentang notis ini atau maklumat anda, lihat [Hubungi](/contact).' },
      ],
    },
    {
      id: 'what',
      heading: 'Apa yang disimpan Kabooom',
      blocks: [
        { dl: [
          { term: 'Akaun anda', text: 'Alamat e-mel dan nama paparan anda. Jika anda log masuk dengan Google, juga gambar yang diberikan Google kepada Kabooom dan butiran log masuk yang disampaikan Google. Bagi setiap kali anda log masuk: bila, jenis pelayar atau telefon, dan alamat rangkaian (IP) asalnya. Tiada kata laluan disimpan: anda log masuk dengan Google atau dengan kod yang dihantar Kabooom melalui e-mel.' },
          { term: 'Acara', text: 'Nama, tempat, tarikh dan rancangan sesuatu acara, siapa yang menyertainya dan jawapan setiap orang ("Going", "Maybe" atau "Can\'t go"), serta undian tarikh. Alamat e-mel orang yang dijemput oleh penganjur.' },
          { term: 'Bil', text: 'Untuk apa bil itu, jumlahnya (termasuk caj perkhidmatan dan cukai yang dibaca daripada resit), siapa yang membayar, apa yang dimakan atau diambil oleh setiap orang, siapa yang telah membayar siapa, dan gambar resit jika ada. Nama orang yang tidak menggunakan Kabooom yang ditambah oleh seseorang pada bil.' },
          { term: 'Butiran pembayaran yang anda tambah', text: 'Nota "How to pay me" anda (yang mungkin termasuk nombor akaun bank) dan kod QR pembayaran, jika anda menambahnya.' },
          { term: 'Slip pemindahan', text: 'Jika anda melampirkan gambar pemindahan bank pada "I\'ve paid", Kabooom menyimpannya hanya sehingga orang yang anda bayar menjawab, kemudian memadamkannya. Slip boleh menunjukkan nombor akaun.' },
          { term: 'Pemberitahuan dan e-mel', text: 'Pemberitahuan dalam loceng anda ("Aina closed Boba run: your share is RM 10.00") dan rekod e-mel yang dihantar Kabooom kepada anda: bila, jenisnya dan sama ada ia sampai.' },
          { term: 'Tetapan anda', text: 'Sama ada anda mahu peringatan bayaran dan e-mel tentang perubahan.' },
          { term: 'Dalam pelayar anda', text: 'Satu kuki yang mengekalkan anda log masuk sehingga 30 hari, dan satu lagi selama beberapa minit semasa anda log masuk dengan Google. Seketika, jawapan yang anda ketik pada jemputan sebelum log masuk. Pilihan anda antara paparan cerah atau gelap, dan sama ada anda telah menutup kad tentang menyimpan Kabooom pada skrin utama. Sehingga anda menutup tab, halaman yang anda buka di dalamnya daripada kad, supaya gerakan yang sama dapat dimainkan apabila anda kembali. Halaman "You\'re offline", untuk dipaparkan apabila tiada sambungan. Tiada kuki iklan atau penjejakan, dan tiada analitik.' },
        ] },
        { p: 'Kabooom tidak meminta lokasi anda, kenalan anda atau nombor telefon anda.' },
      ],
    },
    {
      id: 'purposes',
      heading: 'Mengapa Kabooom menggunakannya',
      blocks: [
        { ul: [
          'Untuk membolehkan anda log masuk dan kekal log masuk, dan memastikan log masuk selamat (contohnya, dengan menghadkan berapa banyak kod boleh diminta).',
          'Untuk menjalankan apa yang anda minta: acara, jemputan dan jawapan, undian tarikh, bil, bahagian, bayaran dan peringatan.',
          'Untuk menghantar e-mel kepada anda: kod log masuk, jemputan, perubahan pada acara, bil yang ditutup, bayaran yang ditanda sebagai telah dibayar, peringatan tentang wang yang anda hutang, dan peringatan sehari sebelum acara yang anda akan hadiri. Anda boleh mematikan sebahagiannya di halaman Account.',
          'Untuk memastikan Kabooom berfungsi: mencari dan membetulkan masalah, dan menghentikan penyalahgunaan.',
          'Untuk memenuhi undang-undang, jika diminta.',
        ] },
        { p: 'Kabooom tidak menggunakan maklumat anda untuk pengiklanan atau pemasaran, dan tidak menjualnya.' },
      ],
    },
    {
      id: 'sources',
      heading: 'Dari mana ia datang',
      blocks: [
        { ul: [
          '**Anda:** apa yang anda taip, pilih dan muat naik.',
          '**Rakan anda:** penganjur menaip alamat e-mel anda untuk menjemput anda, dan orang yang membayar bil boleh menambah nama anda pada bil itu jika anda tidak menggunakan Kabooom.',
          '**Google:** nama, alamat e-mel dan gambar anda, jika anda memilih log masuk dengan Google.',
        ] },
        { p: 'Jika seseorang memberi Kabooom alamat e-mel atau nama anda dan anda tidak menjangkakannya, anda boleh [menghubungi Jun](/contact) untuk membuangnya.' },
      ],
    },
    {
      id: 'who-sees',
      heading: 'Siapa yang boleh melihatnya dalam Kabooom',
      blocks: [
        { ul: [
          '**Orang dalam acara yang sama** melihat nama paparan dan jawapan anda. Pada bil mereka juga melihat hidangan anda, bahagian anda dan sama ada ia telah dibayar. Orang yang membayar melihat sebarang slip pemindahan yang anda lampirkan pada pembayaran mereka, begitu juga penganjur.',
          '**Penganjur** juga melihat alamat e-mel orang yang mereka jemput.',
          '**Orang yang berhutang dengan anda** melihat nota "How to pay me" dan kod QR anda pada bil, dan nota itu ada dalam e-mel yang dihantar Kabooom kepada mereka.',
          '**Sesiapa yang ada pautan jemputan** sesuatu acara boleh melihat nama, tarikh dan tempatnya, dan boleh menyertainya. Kongsikan pautan itu hanya dengan orang yang anda mahu.',
          '**Rakan yang tidak menggunakan Kabooom** hanya mendapat apa yang disalin oleh pembayar ke dalam mesej kepada mereka.',
          '**Orang lain** tidak boleh melihat acara atau bil anda. Kabooom tiada profil awam dan tiada carian orang.',
        ] },
        { p: 'Jun, yang menjalankan Kabooom, boleh mencapai apa yang disimpan untuk memastikannya berjalan dan membetulkan masalah, dan hanya melihat apabila perlu atau apabila undang-undang memerlukannya.' },
      ],
    },
    {
      id: 'sharing',
      heading: 'Dikongsi dengan siapa',
      blocks: [
        { p: 'Kabooom menggunakan syarikat lain untuk beroperasi, dan mereka mengendalikan maklumat anda untuknya. Ia tidak berkongsi dengan sesiapa lagi.' },
        { ul: [
          '**Pengehosan dan pangkalan data:** Vercel (menjalankan laman web) dan Neon (menyimpan pangkalan data).',
          '**Google:** untuk log masuk anda, jika anda memilih Google; untuk menghantar e-mel Kabooom melalui Gmail, jadi alamat e-mel anda dan kandungan e-mel itu melalui Google; dan untuk membaca gambar resit dengan Gemini (lihat di bawah).',
          '**Perkhidmatan mata wang (Frankfurter)** mencari kadar pertukaran untuk bil dalam mata wang lain. Ia hanya dihantar kod mata wang, tiada apa-apa tentang anda.',
          '**Pihak berkuasa,** jika undang-undang memerlukannya.',
        ] },
      ],
    },
    {
      id: 'receipts',
      heading: 'Gambar resit dan Google Gemini',
      blocks: [
        { p: 'Apabila anda menambah gambar resit pada bil, Kabooom menghantarnya kepada perkhidmatan Gemini Google untuk membaca jumlah, nama kedai, caj perkhidmatan dan cukai, dan, jika seseorang meminta, butiran barang. Kabooom menggunakan peringkat percuma Google.' },
        { note: 'Di bawah terma Google untuk peringkat percuma itu, Google mungkin menggunakan apa yang diterimanya untuk menambah baik produknya, dan orang di Google mungkin membacanya. Jadi jangan ambil gambar apa-apa yang peribadi: kad, kad pengenalan, dokumen lain. Resit boleh menunjukkan nama, sebahagian nombor kad atau nombor keahlian, jadi pangkas atau tutup bahagian itu.' },
        { p: 'Anda tidak perlu menambah gambar: anda boleh menaip jumlah sendiri. Gambar yang anda tambah juga disimpan bersama bil dalam pangkalan data Kabooom, supaya orang pada bil itu boleh melihatnya, sehingga bil dipadamkan atau gambar dibuang daripada halaman Edit bil itu.' },
        { p: 'Terma Google sendiri untuk Gemini ada di [ai.google.dev](https://ai.google.dev/gemini-api/terms).' },
      ],
    },
    {
      id: 'abroad',
      heading: 'Maklumat yang keluar dari Malaysia',
      blocks: [
        { p: 'Syarikat di atas juga menjalankan pelayan mereka di negara lain, jadi maklumat anda mungkin disimpan atau dikendalikan di luar Malaysia. Kabooom memilih penyedia yang melindungi maklumat, tetapi undang-undang mereka bukan undang-undang Malaysia. Dengan menggunakan Kabooom, anda bersetuju dengan perkara ini.' },
      ],
    },
    {
      id: 'keeping',
      heading: 'Berapa lama ia disimpan, dan memadamkannya',
      blocks: [
        { ul: [
          'Akaun anda dan apa yang ada di dalamnya kekal sehingga anda memadamkan akaun itu.',
          '**Delete account** ada di halaman Account. Ia bertanya dua kali. Ia ditolak selagi anda menganjurkan acara yang disertai orang lain, atau sesuatu bil masih mengikat anda dengan wang, supaya tiada hutang yang hilang; jika tidak, acara anda yang tiada orang lain dipadamkan, anda keluar daripada yang lain, dan butiran, log masuk, butiran pembayaran, kod QR, pemberitahuan dan rekod e-mel anda dibuang.',
          'Apa yang anda sertai kekal untuk orang lain, seperti bil yang telah selesai, dengan "Former member" di tempat nama anda.',
          'Slip pemindahan dipadamkan sebaik sahaja orang yang anda bayar menjawab, atau apabila bil dipadamkan.',
          'Gambar resit dipadamkan bersama bilnya, atau apabila ia dibuang daripada bil.',
          'Penganjur boleh memadamkan acara apabila tiada apa yang terhutang padanya.',
        ] },
        { p: 'Penyedia pangkalan data Kabooom mungkin menyimpan salinan sandaran untuk seketika selepas sesuatu dipadamkan.' },
      ],
    },
    {
      id: 'rights',
      heading: 'Melihat dan membetulkan maklumat anda',
      blocks: [
        { p: 'Anda boleh meminta untuk melihat maklumat peribadi yang ada pada Kabooom tentang anda, dan untuk membetulkannya. Anda boleh **memuat turun semuanya** dari halaman Account, dalam satu fail, pada bila-bila masa. Kebanyakannya juga boleh anda ubah sendiri: nama anda, "How to pay me" dan kod QR di halaman Account ([Edit profile](/account/edit)). Untuk yang lain, [hubungi Jun](/contact). Jun akan menjawab dalam masa 21 hari, tempoh yang dibenarkan oleh PDPA.' },
        { p: 'Jika anda tidak berpuas hati dengan cara maklumat anda dikendalikan, beritahu Jun dahulu. Anda juga boleh membuat aduan kepada Pesuruhjaya Perlindungan Data Peribadi Malaysia (Jabatan Perlindungan Data Peribadi, [pdp.gov.my](https://www.pdp.gov.my)).' },
      ],
    },
    {
      id: 'choices',
      heading: 'Pilihan anda',
      blocks: [
        { ul: [
          'Matikan peringatan bayaran dan e-mel tentang perubahan di halaman Account.',
          'Tambah bil tanpa gambar resit: taip jumlahnya.',
          'Biarkan "How to pay me" dan kod QR kosong, atau ubahnya pada bila-bila masa.',
          'Tinggalkan acara, jika tiada apa yang terhutang.',
          'Padam akaun anda, dan semua yang di atas yang milik anda akan dibuang.',
        ] },
        { p: 'Jika anda bersetuju dengan sesuatu dan berubah fikiran, memadamkan akaun anda atau memberitahu Jun menarik balik persetujuan itu.' },
      ],
    },
    {
      id: 'voluntary',
      heading: 'Apa yang anda mesti beri, dan apa yang tidak',
      blocks: [
        { p: 'Alamat e-mel dan nama paparan anda diperlukan untuk mempunyai akaun Kabooom. Tanpanya anda tidak boleh menggunakan Kabooom. Yang lain terpulang kepada anda: gambar, "How to pay me", kod QR, slip pemindahan.' },
      ],
    },
    {
      id: 'security',
      heading: 'Memastikannya selamat',
      blocks: [
        { p: 'Kabooom disampaikan melalui sambungan selamat (HTTPS). Tiada kata laluan yang boleh bocor: log masuk dengan Google atau dengan kod sekali guna. Sesi log masuk tamat selepas 30 hari. Apa yang disimpan hanya ditunjukkan kepada orang yang diterangkan di atas. Tiada sistem yang selamat sepenuhnya. Jika sesuatu yang menjejaskan maklumat anda berlaku, Jun akan memberitahu anda, dan pihak berkuasa, seperti yang dikehendaki undang-undang.' },
      ],
    },
    {
      id: 'children',
      heading: 'Orang muda',
      blocks: [
        { p: 'Kabooom tidak dibuat untuk kanak-kanak. Jika anda berumur di bawah 18 tahun, sila gunakannya dengan kebenaran ibu bapa atau penjaga.' },
      ],
    },
    {
      id: 'changes',
      heading: 'Perubahan pada notis ini',
      blocks: [
        { p: 'Jika Kabooom mengubah apa yang disimpannya atau dengan siapa ia berkongsi, halaman ini akan berubah, bersama tarikh di atas. Perubahan yang penting kepada anda juga akan dinyatakan dalam aplikasi atau melalui e-mel.' },
      ],
    },
  ],
};
