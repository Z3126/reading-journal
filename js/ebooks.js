/* 公版馆藏：文件来自 Project Gutenberg，书目信息与中文简介为本项目整理。 */
(function (global) {
  "use strict";

  const EBOOKS = [
    {
      id: "alice",
      title: "爱丽丝漫游奇境",
      originalTitle: "Alice's Adventures in Wonderland",
      author: "刘易斯·卡罗尔",
      originalAuthor: "Lewis Carroll",
      originalAuthorShort: "Lewis Carroll",
      published: "1865",
      category: "幻想文学",
      language: "English",
      chapters: 12,
      palette: "mustard",
      monogram: "爱",
      file: "assets/ebooks/alice.epub",
      sourceUrl: "https://www.gutenberg.org/ebooks/11",
      license: "Public domain in the USA",
      blurb:
        "跟着一只揣着怀表的白兔掉进兔子洞。在这里，喝一口水会变小，说一句话会惹恼脾气很大的红心王后。",
    },
    {
      id: "pride-prejudice",
      title: "傲慢与偏见",
      originalTitle: "Pride and Prejudice",
      author: "简·奥斯汀",
      originalAuthor: "Jane Austen",
      originalAuthorShort: "Jane Austen",
      published: "1813",
      category: "情感小说",
      language: "English",
      chapters: 61,
      palette: "tomato",
      monogram: "傲",
      file: "assets/ebooks/pride-prejudice.epub",
      sourceUrl: "https://www.gutenberg.org/ebooks/1342",
      license: "Public domain in the USA",
      blurb:
        "班纳特家的五个女儿、一位不请自来的邻居，还有一桩让人津津乐道的乡间婚事。第一印象可靠吗？",
    },
    {
      id: "sherlock-holmes",
      title: "福尔摩斯冒险史",
      originalTitle: "The Adventures of Sherlock Holmes",
      author: "阿瑟·柯南·道尔",
      originalAuthor: "Arthur Conan Doyle",
      originalAuthorShort: "Arthur Conan Doyle",
      published: "1892",
      category: "推理小说",
      language: "English",
      chapters: 12,
      palette: "blue",
      monogram: "侦",
      file: "assets/ebooks/sherlock-holmes.epub",
      sourceUrl: "https://www.gutenberg.org/ebooks/1661",
      license: "Public domain in the USA",
      blurb:
        "十二桩写给夏洛克·福尔摩斯的案子。和医生华生一起，在细节里找出那个不容易被看见的答案。",
    },
  ];

  global.YejianEbooks = Object.freeze({
    all: function () {
      return EBOOKS.map(function (book) {
        return Object.assign({}, book);
      });
    },
    find: function (id) {
      return (
        EBOOKS.find(function (book) {
          return book.id === id;
        }) || null
      );
    },
  });
})(window);
