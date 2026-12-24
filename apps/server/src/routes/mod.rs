//! Every address of the site, as apps/web/src/routes has them; each file here holds the pages and endpoints of one part.
mod home;
mod import;
mod piesne;
mod platno;
mod program;
mod spevniky;
mod spolocenstva;
mod zoznam;

use crate::ev::{Endpoint, Page};

const PAGE_LISTS: [&[&Page]; 8] = [home::PAGES, import::PAGES, piesne::PAGES, platno::PAGES, program::PAGES, spevniky::PAGES, spolocenstva::PAGES, zoznam::PAGES];
const ENDPOINT_LISTS: [&[&Endpoint]; 8] = [home::ENDPOINTS, import::ENDPOINTS, piesne::ENDPOINTS, platno::ENDPOINTS, program::ENDPOINTS, spevniky::ENDPOINTS, spolocenstva::ENDPOINTS, zoznam::ENDPOINTS];

pub fn pages() -> impl Iterator<Item = &'static Page> {
    PAGE_LISTS.iter().flat_map(|l| l.iter().copied())
}
pub fn endpoints() -> impl Iterator<Item = &'static Endpoint> {
    ENDPOINT_LISTS.iter().flat_map(|l| l.iter().copied())
}
