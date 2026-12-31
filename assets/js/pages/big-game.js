/* Big Game Week pitch page: hidden until KIL_FLAGS.bigGameWeek is true, or ?preview=1. */
(function(){
  'use strict';
  if((window.KIL_FLAGS&&window.KIL_FLAGS.bigGameWeek===true)||/[?&]preview=1(?:&|$)/.test(location.search)) document.documentElement.classList.add('bg-on');
  else location.replace('/');
})();
