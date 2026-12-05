(() => {
  const styles = [
    ['Editorial', 'serif', 0], ['Postcard', 'sans-serif', 1], ['Gallery', 'serif', 2],
    ['Ribbon', 'sans-serif', 3], ['Arch', 'serif', 4], ['Scrapbook', 'serif', 5],
    ['Frame', 'sans-serif', 6], ['Feature', 'serif', 7], ['Studio', 'sans-serif', 8],
    ['Keepsake', 'serif', 9]
  ];
  const occasions = {
    Birthday: ['confetti', [
      ['Cake & Candles','#fff1df','#b84a1c'],['Pink Party','#fff0f4','#a42450'],['Make a Wish','#e7ecff','#414b9a'],['Birthday Bash','#ffdfbf','#a23c38'],['Rainbow Wishes','#f2e8ff','#613a85'],['Party Polaroids','#eaf3ec','#27604b'],['Golden Age','#fff4da','#81571b'],['Big Day','#e2f3fc','#175469'],['Confetti Club','#fdf3cb','#954525'],['A Year Sweeter','#ffe4e0','#982f42']]],
    Love: ['heart', [
      ['Our Love Story','#f9e7e4','#8b2b43'],['Letters to You','#fff0dc','#863726'],['Always Us','#f3e9f3','#792e65'],['All My Heart','#fcdae1','#9a2444'],['The Two of Us','#fbede7','#753c42'],['Love Notes','#fff5dc','#7e4a31'],['Red Thread','#fce8e2','#9f302c'],['Together','#e5eae0','#3b5948'],['Little Moments','#f4e6d1','#6d4430'],['Only You','#eadfec','#5e3f72']]],
    Wedding: ['floral', [
      ['The Wedding Edit','#f6eee0','#78592f'],['Our Vows','#eff0e3','#3b5643'],['Ivory Ceremony','#f4efea','#68524c'],['Wedding Bells','#f7e6de','#863b37'],['Mandap Memories','#fff1db','#8a481c'],['The Wedding Album','#eae0da','#694d44'],['Rose Garland','#f5e2e6','#84364d'],['Wedding Weekend','#e8edeb','#315c51'],['Together Today','#f2e6d7','#84612d'],['Ever After','#ebe1ef','#644769']]],
    'Baby & Barasala': ['stars', [
      ['Hello Little One','#fbecdb','#8b573d'],['Little Steps','#e1f1ec','#286252'],['Tiny Toes','#efe7fb','#624c84'],['Barasala Blessings','#fff0d2','#805522'],['Our Little Star','#e4edff','#3d5680'],['First Smiles','#ffebe7','#8e4d4c'],['Sweet Beginnings','#f3eddb','#756531'],['Baby Days','#dcece7','#37665f'],['Little Moon','#e8e8f4','#5c5681'],['A Precious Name','#f8e6ef','#914762']]],
    Anniversary: ['floral', [
      ['Years Together','#f5e4db','#803f36'],['Still in Love','#ece2ee','#68436b'],['Time & Togetherness','#edf0e5','#526342'],['Another Year','#f9e8ce','#815621'],['Our Milestones','#efeadb','#6d5837'],['Through the Years','#f3e2db','#814540'],['Golden Memories','#f9ebc9','#755018'],['With You','#e4edeb','#325c56'],['For Always','#f2e4e8','#874653'],['A Life Together','#ebe7f3','#585079']]],
    Family: ['floral', [
      ['Family Album','#f0e9d8','#5e573c'],['Home Stories','#e8eee1','#456343'],['Around the Table','#f9e4d7','#934e38'],['Our Family Tree','#edf0de','#55663b'],['Growing Together','#ffedda','#8a5333'],['Sunday Memories','#ebe4d9','#76533c'],['The Family Edition','#e0ebe8','#325e59'],['Home & Heart','#f6e5e4','#85494d'],['Generations','#ece4d7','#725743'],['All of Us','#e9e4f0','#5d5074']]],
    Friendship: ['confetti', [
      ['Better Together','#fff0c9','#8c4d20'],['Best Friend Days','#f8e5f1','#8a3464'],['The Group Album','#e4edff','#475787'],['Same Team','#fae0cb','#8c4028'],['Friends Forever','#e8eedb','#4d653c'],['Inside Jokes','#ede5f8','#694787'],['Side by Side','#f7e5df','#89453d'],['The Good Days','#dff1eb','#246554'],['Our Favourite People','#fff1dc','#8f4d29'],['The Reunion','#e5e9f5','#4f507c']]],
    Travel: ['compass', [
      ['The Travel Journal','#e8eee2','#3f6046'],['Postcards Home','#f8e9d4','#805130'],['Weekend Away','#deeff2','#2d6370'],['The Long Route','#f6e2d3','#8b4731'],['Under Open Skies','#e5edfd','#405e87'],['Road Trip Roll','#f2e8d5','#745b35'],['Somewhere New','#dfece3','#316448'],['From Hill to Sea','#dfeef0','#2c6370'],['The City Edit','#ece7e0','#5a4d46'],['A Ticket to Remember','#f3e3e8','#84455e']]]
  };

  window.CartwalaSpiralDesigns = Object.entries(occasions).flatMap(([occasion, [motif, entries]], group) =>
    entries.map(([title, paper, ink], index) => ({
      id: `cw-${group + 1}-${index + 1}`, occasion, title, paper, ink, motif,
      style: styles[index][0], font: styles[index][1], layout: styles[index][2]
    })));
})();
