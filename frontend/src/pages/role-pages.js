const staticPage=(title,body)=>{nav('home');app.innerHTML=`<section class="panel static-page"><p class="eyebrow">CINESEAT</p><h1>${title}</h1>${body}</section>`};
function customerMovieDetails(){staticPage('Movie details','<p>This page is not built yet. Use Movies to choose a film and start a booking.</p><a class="play" href="/movies" onclick="history.pushState({},\"\",\"/movies\");movies();return false">Browse movies</a>')}
function checkoutPage(){staticPage('Checkout','<p>No seats are selected. Choose a movie and seats before checkout.</p><a class="play" href="/movies" onclick="history.pushState({},\"\",\"/movies\");movies();return false">Choose seats</a>')}
function ticketPage(){staticPage('Ticket','<p>Your ticket can only be shown after a verified customer session or staff authorization.</p><p class="note">Ticket details are not exposed by the route alone.</p>')}
function customerHelp(){staticPage('Help','<p>Customer support content is not built yet.</p>')}
function customerPolicy(title){staticPage(title,'<p>This policy page is not built yet.</p>')}
