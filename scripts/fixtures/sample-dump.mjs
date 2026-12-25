// A few rows in the format of the old site's MySQL dump. The migration test, the CI build and the smoke test all
// start from it, so none of them needs the real dump, which holds every account's password hash.
export const SAMPLE_DUMP = [
  "INSERT INTO `users` (`id`, `username`, `name`, `password`, `group_id`, `date_created`, `admin`) VALUES",
  "(3, 'arnie', 'Matej Gába', 'x', NULL, '2024-01-01 10:00:00', 0),",
  "(7, 'karel', 'Karol', 'x', NULL, '2024-01-01 10:00:00', 1);",
  "INSERT INTO `categories` (`id`, `name`) VALUES",
  "(1, 'Piesne');",
  // a song's owner is a username on the old site; 'zmazany' has no account any more
  "INSERT INTO `songs` (`id`, `title`, `artist`, `category`, `capo`, `capo_alt`, `owner`, `is_public`, `is_nsfw`, `is_fixed`, `tags`, `youtube_link`, `views`, `create_date`, `modified_date`, `content`, `instruments`) VALUES",
  "(84, 'Ruty šuty', NULL, 1, 0, NULL, 'arnie', 1, 0, 1, 'easy,trampská', NULL, 12, '2024-01-01 10:00:00', NULL, 'C G\\nRuty šuty', ''),",
  "(85, 'Bez účtu', 'Niekto', 1, 2, NULL, 'zmazany', 1, 0, 0, '', NULL, 0, '2024-01-01 10:00:00', NULL, 'Am\\nTra la', '');",
  "INSERT INTO `songbooks` (`id`, `name`, `description`, `owner`, `is_public`, `group_id`, `create_date`, `modified_date`, `categories`, `songs`) VALUES",
  "(1, 'Tábor 2026', 'Piesne na tábor', 7, 1, NULL, '2026-06-01 10:00:00', '2026-06-02 10:00:00', '1-Úvod', '1-84,1-85');",
  "INSERT INTO `activity_log` (`id`, `username`, `type`, `time`, `description`) VALUES",
  "(1, 'karel', 'add', '2026-06-02 10:00:00', 'Added \\'Ruty šuty\\' by Trampská');",
].join('\n') + '\n';
