"""
The Generations tab's markup: every image you have generated, newest first or
in the order its Order menu picks (#478).

Static HTML only, as the other tabs: javascript/tabs/generations.mjs fills the
grid from the API. A tile per generation - its first images, and how many it
has - or per group of images, "Group by" says what; a click on one opens it
in a grid of its own, with Back. A search narrows them to the images whose
prompts hold its words, or that a task of the Queue made.
"""
import gradio as gr

from ..scheduler.load import wire_send_buttons
from .header import header_actions


def create_generations_ui():
    """Create the Generations tab UI."""
    with gr.Blocks(analytics_enabled=False) as generations_tab:
        gr.HTML("""
            <div id="generations_app">
                <div class="gen-header">
                    <h2>Generations</h2>
                    <!-- actions -->
                </div>

                <!-- Notes to the user per release: filled by shared/notes.mjs -->
                <div id="gen_notes" class="mm-notes"></div>

                <!-- Held at the top while the grid scrolls, as the other
                     tabs' banners are: the switches, Back, the banner. -->
                <div class="gen-sticky-head">
                <!-- Its controls in groups, each moving as one when the tab is too
                     narrow for one row and the toolbar wraps onto more (#444) -->
                <div class="gen-toolbar">
                    <!-- Search: Enter searches; emptied, it shows everything again -->
                    <input type="search" id="gen_search" class="gen-search" data-action="generations.search"
                           placeholder="Search prompts, or image:12 version:345 model:67 task:17" aria-label="Search your generations"
                           title="Every word must be in an image's prompt or negative prompt; a &quot;quoted phrase&quot; as one. image:12,13 - those images. version:345 - the images made with a file of that Civitai version, as any resource; model:67 - of any version of that model. generation:41,42 - every image of those generations. task:17 - the images task 17 of the Queue made. Several ids: any of them; words and keys together: all.">
                    <span class="gen-tool-group">
                    <!-- Order (#478): newest first, or another order, kept in this
                         browser; its list filled by generations.mjs. Ids of its
                         own: the Civitai Images tab's are on the same page -->
                    <span class="gen-view-switch gen-order-menu">
                        <span class="gen-group-anchor">
                            <button type="button" id="gen_order" class="gen-group-button"
                                    data-hint="The order the images come in"
                                    title="Order (Newest first)&#10;The order the images come in"
                                    aria-haspopup="true" aria-expanded="false"><span class="gen-group-text">Order (Newest first)</span></button>
                            <div id="gen_order_list" class="gen-order-list gen-menu-panel" hidden></div>
                        </span>
                    </span>
                    <!-- The seed and New seed, shown while the order is Shuffled -->
                    <span class="gen-tool-group" id="gen_seed_part" hidden>
                    <!-- The seed: typed, it is kept and the grid starts again in its order -->
                    <label class="gen-view-switch" title="The same seed always gives the same order; another seed, another order">
                        Seed
                        <input type="number" id="gen_seed" class="gen-search gal-seed" min="1" max="2147483647" step="1"
                               data-action="generations.seed" aria-label="Sorting seed">
                    </label>
                    <!-- New seed: the Civitai Images tab's die (#481) -->
                    <button type="button" class="gal-icon-btn" id="gen_new_seed" data-action="generations.newSeed"
                            title="New seed: a seed at random, and the tiles in a new order"
                            aria-label="New seed">
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"
                             stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="3.5" width="17" height="17" rx="3"/>
                            <g fill="currentColor" stroke="none"><circle cx="8.5" cy="8.5" r="1.5"/><circle cx="15.5" cy="8.5" r="1.5"/>
                            <circle cx="12" cy="12" r="1.5"/><circle cx="8.5" cy="15.5" r="1.5"/><circle cx="15.5" cy="15.5" r="1.5"/></g></svg>
                    </button>
                    </span>
                    </span>
                    <span class="gen-tool-group">
                    <!-- Group by: a menu, each grouping with a "then by" list beside
                         it, filled by generations.mjs -->
                    <!-- The button says what it groups by; its hint, on hover under
                         the whole text, says what Group by does. The list opens
                         under the button, from its left edge -->
                    <span class="gen-view-switch gen-group-menu">
                        <span class="gen-group-anchor">
                            <button type="button" id="gen_group_by" class="gen-group-button"
                                    data-hint="Gather images that share something, whatever generation they are of"
                                    title="Group by&#10;Gather images that share something, whatever generation they are of"
                                    aria-haspopup="true" aria-expanded="false"><span class="gen-group-text">Group by</span></button>
                            <div class="gen-group-list gen-menu-panel" hidden></div>
                        </span>
                    </span>
                    </span>
                    <span class="gen-tool-group">
                    <!-- Same-size tiles, Preserve order until #478: its box's id and
                         the tick kept in the browser stay as they were -->
                    <label class="gen-view-switch" title="Every tile the same size, strictly in the order chosen: wide images are cropped to a single column rather than a later tile filling in beside them">
                        <input type="checkbox" id="gen_preserve_order" data-action="generations.preserveOrder">
                        Same-size tiles
                    </label>
                    <label class="gen-view-switch" title="Every image a tile of its own, instead of a tile per generation. Groups stay groups; a group opens onto its images.">
                        <input type="checkbox" id="gen_expand" data-action="generations.expand">
                        Expand generations
                    </label>
                    <label class="gen-view-switch" title="Choose the checkpoint at every Send. Every Send in this tab opens the Resources dialog first, where you pick the checkpoint to send with: the image's own, one that suits it, or any of yours.">
                        <input type="checkbox" id="gen_choose_checkpoint" data-action="generations.chooseCheckpoint">
                        Choose checkpoint
                    </label>
                    <label class="gen-view-switch" title="Rate each image's NSFW level: a row of levels under every image">
                        <input type="checkbox" id="gen_rate" data-action="generations.rating">
                        Rate
                    </label>
                    <label class="gen-view-switch" title="Tick batches and images, then save or delete them all at once. A batch's tick is the whole generation">
                        <input type="checkbox" id="gen_select" data-action="generations.selecting">
                        Select
                    </label>
                    </span>
                    <span id="gen_select_bar" class="mm-select-bar" hidden></span>
                    <span class="gen-toolbar-fill"></span>
                    <!-- At the right end; Previous Position's button joins them, before Sync images -->
                    <span class="gen-tool-group gen-toolbar-actions">
                    <button type="button" class="mm-btn secondary" id="gen_sync_btn"
                            data-action="generations.syncImages"
                            title="Add the images already in Forge's result folders, and folders you add, to this tab. The files stay where they are.">Sync images</button>
                    <button type="button" class="mm-btn secondary" id="gen_refresh_btn"
                            data-action="generations.refresh">Refresh</button>
                    </span>
                </div>

                <!-- Sync images, while it runs and once it has ended: filled by generations.mjs -->
                <div id="gen_sync_panel" class="model-manager-sync-progress gen-sync-panel" hidden>
                    <div class="sync-progress-bar"><div class="sync-progress-fill" id="gen_sync_fill"></div></div>
                    <div class="gen-sync-line">
                        <span class="sync-progress-text" id="gen_sync_text"></span>
                        <button type="button" class="mm-btn mm-btn-small secondary" id="gen_sync_cancel"
                                data-action="generations.cancelSync">Cancel</button>
                        <button type="button" class="mm-btn mm-btn-small secondary" id="gen_sync_close"
                                data-action="generations.closeSyncPanel" hidden>Close</button>
                    </div>
                    <details id="gen_sync_errors" class="mm-misplaced" hidden>
                        <summary id="gen_sync_errors_summary"></summary>
                        <ul id="gen_sync_errors_list"></ul>
                    </details>
                </div>

                <!-- Inside a group or a batch: Back, and where it is -->
                <div id="gen_path"></div>
                <!-- The banner: what is stored, and the NSFW switch -->
                <div id="gen_banner"></div>
                </div>
                <div id="gen_grid" class="gen-grid"></div>
                <!-- Sync images' dialog: the folders, what is new in each, and how -->
                <dialog id="gen_sync_dialog" class="mm-window" aria-labelledby="gen_sync_dialog_title">
                    <div class="mm-dialog">
                        <h3 id="gen_sync_dialog_title">Sync images</h3>
                        <div class="mm-dialog-note">Adds the images already in these folders to this tab, as
                            generations. The files stay where they are. Images already here are left as they are.</div>
                        <div class="mm-dialog-section">
                            <div class="mm-dialog-heading">Folders</div>
                            <div id="gen_sync_folders"></div>
                            <div class="gen-sync-add">
                                <input type="text" id="gen_sync_add_path" class="mm-settings-input"
                                       placeholder="Another folder: its full path" autocomplete="off">
                                <button type="button" class="mm-btn mm-btn-small secondary" id="gen_sync_add"
                                        data-action="generations.addSyncFolder" disabled
                                        title="Type a folder's full path first">Add</button>
                            </div>
                            <div class="mm-dialog-note" id="gen_sync_add_note" hidden></div>
                            <label class="mm-dialog-option" title="The images synced before are read again with today's reading and matching, and their generations rebuilt. Ratings, deleted images and recorded generations are kept.">
                                <input type="checkbox" id="gen_sync_force" data-action="generations.syncForce">
                                <span>Read every image again</span>
                            </label>
                        </div>
                        <div class="mm-dialog-section">
                            <div class="mm-dialog-heading">Images without infotext</div>
                            <label class="mm-dialog-option" title="Images in one folder whose file names say the same settings, which hold the same prompts another tool wrote into them, or none, and which were saved close together, become one batch, as one press of Generate made them.">
                                <input type="checkbox" id="gen_sync_group">
                                <span>Group images with similar file names into one batch</span>
                            </label>
                            <label class="mm-dialog-option" title="Given to the images this sync brings without infotext, and without a prompt another tool wrote into the file, and kept with them. A rating you give an image wins.">
                                <span>Default NSFW level for images without infotext</span>
                                <select id="gen_sync_level" class="mm-dialog-select"></select>
                            </label>
                        </div>
                        <div class="mm-dialog-section">
                            <div class="mm-dialog-heading">Thumbnails</div>
                            <label class="mm-dialog-option" title="After the sync, a small copy of every image without one, 450 pixels tall: tiles load it instead of the full file. The viewer still shows the full file. Remembered for the next sync, and in the settings.">
                                <input type="checkbox" id="gen_sync_thumbs" data-action="generations.syncThumbs">
                                <span>Make thumbnails</span>
                            </label>
                            <div id="gen_sync_thumbs_where" class="mm-dialog-sub" hidden>
                                <label class="mm-dialog-option" title="All in one folder. Empty: a thumbnails folder beside the database.">
                                    <input type="radio" name="gen_sync_thumbs_place" value="In a folder" data-action="generations.syncThumbsPlace">
                                    <span>In a folder</span>
                                </label>
                                <div class="gen-sync-add mm-dialog-sub" id="gen_sync_thumbs_folder_row">
                                    <input type="text" id="gen_sync_thumbs_folder" class="mm-settings-input"
                                           placeholder="Empty: beside the database" autocomplete="off">
                                </div>
                                <label class="mm-dialog-option" title="In a .thumbnails folder next to each image, which Sync images skips.">
                                    <input type="radio" name="gen_sync_thumbs_place" value="Beside each image" data-action="generations.syncThumbsPlace">
                                    <span>Beside each image</span>
                                </label>
                            </div>
                        </div>
                        <div class="mm-dialog-estimate" id="gen_sync_estimate"></div>
                        <div class="mm-dialog-actions">
                            <button type="button" class="mm-btn secondary" data-action="generations.closeSyncDialog">Cancel</button>
                            <button type="button" class="mm-btn primary" id="gen_sync_start"
                                    data-action="generations.startSync">Start</button>
                        </div>
                    </div>
                </dialog>
                <div id="gen_status" class="gen-status"></div>
                <!-- Scrolled near, it loads the next part -->
                <div id="gen_sentinel" class="gen-sentinel"></div>
            </div>
        """.replace("<!-- actions -->", header_actions("generations")), elem_id="generations_container")
        # Send's hidden buttons, if this is the first of our tabs built (#7).
        wire_send_buttons()

    return generations_tab
