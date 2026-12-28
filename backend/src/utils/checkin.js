function checkinError(booking,showDate,today=new Date().toISOString().slice(0,10)){
 if(!booking)return 'Ticket not found.';
 if(booking.cancelled)return 'This booking was cancelled.';
 if(booking.checked_in_at)return 'This ticket has already been checked in.';
 if(showDate!==today)return 'This ticket can only be checked in on its show date.';
 return null;
}
module.exports={checkinError};
