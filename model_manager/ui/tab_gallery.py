"""
The Civitai Images tab's markup (#209): the Civitai images stored for the models in
the library, laid out as the Generations tab lays out your own, in an order a
sorting seed picks.

Static HTML only, as the other tabs: javascript/tabs/gallery.mjs fills the grid
from the API. It draws the Generations tab's grid, so it takes its classes
(gen-), and the stylesheet names both tabs in each rule; its own ids are gal_.
"""
import gradio as gr

from ..scheduler.load import wire_send_buttons
from .header import header_actions


def create_gallery_ui():
    """Create the Civitai Images tab UI."""
    with gr.Blocks(analytics_enabled=False) as gallery_tab:
        gr.HTML("""
            <div id="gallery_app">
                <div class="gen-header">
                    <h2>Civitai Images</h2>
                    <!-- actions -->
                </div>

                <!-- Notes to the user per release: filled by shared/notes.mjs -->
                <div id="gal_notes" class="mm-notes"></div>

                <!-- What this tab shows, until closed: gallery.mjs shows it, and
                     remembers a Close in this browser. Drawn as a note is. -->
                <div id="gal_about" class="mm-banner mm-note mm-note-intro" hidden>
                    <span class="mm-banner-icon">i</span>
                    <span class="mm-note-body">
                        <strong>Only the images already stored for your library</strong>
                        <span class="mm-banner-note">This tab shows the Civitai images stored for the models in your
                            library: those a Sync with Civitai stored, and those loaded in a model's gallery in the
                            Model Manager. It asks Civitai for more only when you press Load more from Civitai:
                            search for a model or a version, such as model:12345, and the button is at the end of
                            its images.</span>
                    </span>
                    <span class="mm-note-buttons">
                        <button type="button" class="mm-btn secondary mm-btn-small mm-note-dismiss"
                                data-action="gallery.closeAbout" title="Hide this message in this browser">Close</button>
                    </span>
                </div>

                <!-- Civitai mode's own message (#481), until closed: shown in its place -->
                <div id="gal_about_civitai" class="mm-banner mm-note mm-note-intro" hidden>
                    <span class="mm-banner-icon">i</span>
                    <span class="mm-note-body">
                        <strong>Images from Civitai, at random</strong>
                        <span class="mm-banner-note">Civitai mode draws images at random from Civitai, your library's
                            or not, by the seed: from those posted in the period picked under Uploaded, or from all of
                            it. The same seed, filters and period bring the same images back, in their order, until
                            the period's start is worked out again, every 12 hours, with newer ones among them; the die
                            beside the seed draws others. No drawn image is stored. Each part of the grid is one or
                            more requests to Civitai.</span>
                    </span>
                    <span class="mm-note-buttons">
                        <button type="button" class="mm-btn secondary mm-btn-small mm-note-dismiss"
                                data-action="gallery.closeAboutCivitai" title="Hide this message in this browser">Close</button>
                    </span>
                </div>

                <!-- Held at the top while the grid scrolls: the seed, Group by, Back, the banner -->
                <div class="gen-sticky-head">
                <!-- Its controls in groups, each moving as one when the tab is too
                     narrow for one row and the toolbar wraps onto more (#444) -->
                <div class="gen-toolbar">
                    <!-- Library mode, the images stored for the library, or Civitai mode, images
                         drawn at random from Civitai (#481), from a period (#485); every page load opens on Library -->
                    <span class="gen-tool-group">
                    <div class="mm-settings-seg filter-banner-modes" id="gal_mode" role="radiogroup"
                         aria-label="Which images the tab shows">
                        <label class="mm-settings-seg-option" title="The Civitai images stored for the models in your library">
                            <input type="radio" name="gal_mode" value="library" checked data-action="gallery.mode"><span>Library</span>
                        </label>
                        <label class="mm-settings-seg-option" title="Images drawn at random from Civitai by the seed, from the period picked under Uploaded. Nothing is stored.">
                            <input type="radio" name="gal_mode" value="civitai" data-action="gallery.mode"><span>Civitai</span>
                        </label>
                    </div>
                    </span>
                    <!-- Search: Enter searches; emptied, it shows everything again (#283) -->
                    <input type="search" id="gal_search" class="gen-search gal-library-only" data-action="gallery.search"
                           placeholder="Search prompts, or image:12 version:345 model:67" aria-label="Search Civitai's images"
                           title="Every word must be in an image's prompt or negative prompt; a &quot;quoted phrase&quot; as one. image:12,13 - those Civitai images. version:345 - the images made with that Civitai version, as any resource, or shown in its gallery; model:67 - of any version of that model. sampler:&quot;DPM2 a&quot; or scheduler:beta57 - the images whose data gives that sampler or schedule type. Several ids: any of them; words and keys together: all.">
                    <span class="gen-tool-group">
                    <!-- Order (#444, #360): Shuffled - the seed's - or an order of the
                         images' own, kept in this browser; filled by gallery.mjs -->
                    <!-- Each menu button says its name and what is chosen; its hint,
                         on hover under the whole text, says what it does -->
                    <span class="gen-view-switch gen-order-menu gal-library-only">
                        <span class="gen-group-anchor">
                            <button type="button" id="gal_order" class="gen-group-button"
                                    data-hint="The order the images come in"
                                    title="Order (Shuffled)&#10;The order the images come in"
                                    aria-haspopup="true" aria-expanded="false"><span class="gen-group-text">Order (Shuffled)</span></button>
                            <div id="gal_order_list" class="gen-order-list gen-menu-panel" hidden></div>
                        </span>
                    </span>
                    <!-- Uploaded (#485): Civitai mode's period, in Order's place; filled by gallery.mjs -->
                    <span class="gen-view-switch gen-period-menu gal-civitai-only">
                        <span class="gen-group-anchor">
                            <button type="button" id="gal_period" class="gen-group-button"
                                    data-hint="Only images posted to Civitai in this time"
                                    title="Uploaded (Last ~30 days)&#10;Only images posted to Civitai in this time"
                                    aria-haspopup="true" aria-expanded="false"><span class="gen-group-text">Uploaded (Last ~30 days)</span></button>
                            <div id="gal_period_list" class="gen-order-list gen-menu-panel" hidden></div>
                        </span>
                    </span>
                    <!-- The seed and New seed, shown while the order is Shuffled -->
                    <span class="gen-tool-group" id="gal_seed_part">
                    <!-- The seed: typed, it is kept and the grid starts again in its order -->
                    <label class="gen-view-switch" title="The same seed always gives the same order; another seed, another order">
                        Seed
                        <input type="number" id="gal_seed" class="gen-search gal-seed" min="1" max="2147483647" step="1"
                               data-action="gallery.seed" aria-label="Sorting seed">
                    </label>
                    <!-- New seed: a die, as small as the box beside it (#481) -->
                    <button type="button" class="gal-icon-btn" id="gal_new_seed" data-action="gallery.newSeed"
                            title="New seed: a seed at random. In Library mode it puts the images in a new order; in Civitai mode it draws other images."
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
                         it, filled by gallery.mjs -->
                    <span class="gen-view-switch gen-group-menu gal-library-only">
                        <span class="gen-group-anchor">
                            <button type="button" id="gal_group_by" class="gen-group-button"
                                    data-hint="Gather the images that share something"
                                    title="Group by&#10;Gather the images that share something"
                                    aria-haspopup="true" aria-expanded="false"><span class="gen-group-text">Group by</span></button>
                            <div class="gen-group-list gen-menu-panel" hidden></div>
                        </span>
                    </span>
                    <!-- Filters (#444): one panel, a section per filter, each by the
                         image's gallery model; off at each page load unless saved (#481's
                         follow-up 2). Filled by gallery.mjs -->
                    <span class="gen-group-anchor">
                        <button type="button" id="gal_filters" class="gen-group-button gen-filters-button"
                                data-hint="Narrow the images to some base models, commercial uses, types, or images or videos: by the model whose gallery an image is shown under"
                                title="Filters&#10;Narrow the images to some base models, commercial uses, types, or images or videos: by the model whose gallery an image is shown under"
                                aria-haspopup="true" aria-expanded="false"><span class="gen-group-text">Filters</span></button>
                        <div id="gal_filters_panel" class="gen-filters-panel gen-menu-panel" hidden></div>
                    </span>
                    <!-- Civitai mode's ticks wait for Apply (#481's follow-up 2): one draw for a run of
                         ticks. Always there in that mode, off while nothing waits, so nothing moves. -->
                    <button type="button" class="mm-btn secondary gal-civitai-only" id="gal_filters_apply"
                            data-action="gallery.applyFilters" disabled
                            title="Draw again with the filters ticked">Apply</button>
                    <!-- Each mode's filter, kept in the browser for the next page load (#481's follow-up 2) -->
                    <button type="button" class="gal-icon-btn gal-filters-save" id="gal_filters_save"
                            data-action="gallery.saveFilters"
                            title="Save the filters: they come back at every page load"
                            aria-label="Save the filters: they come back at every page load">
                        <svg class="gal-save-disk" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor"
                             stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M5 3.5h11l3.5 3.5v12a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 19V5A1.5 1.5 0 0 1 5 3.5z"/>
                            <path d="M7.5 3.5v5h8v-5"/><rect x="7" y="13" width="10" height="7.5" rx="1"/></svg>
                        <svg class="gal-save-tick" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor"
                             stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>
                    </button>
                    <span id="gal_filters_said" class="gal-said" role="status"></span>
                    </span>
                    <span class="gen-tool-group">
                    <label class="gen-view-switch" title="Choose the checkpoint at every Send. Every Send in this tab opens the Resources dialog first, where you pick the checkpoint to send with: the image's own, one that suits it, or any of yours.">
                        <input type="checkbox" id="gal_choose_checkpoint" data-action="gallery.chooseCheckpoint">
                        Choose checkpoint
                    </label>
                    <label class="gen-view-switch gal-library-only" title="Rate each image's NSFW level: a row of levels under every image. Your rating takes the place of the level worked out from Civitai's, here and in the image's model's gallery in the Model Manager; click it again to clear it.">
                        <input type="checkbox" id="gal_rate" data-action="gallery.rating">
                        Rate
                    </label>
                    </span>
                    <span class="gen-toolbar-fill"></span>
                    <!-- At the right end; Previous Position's button joins them, before Refresh -->
                    <span class="gen-tool-group gen-toolbar-actions">
                    <button type="button" class="mm-btn secondary" id="gal_refresh_btn"
                            data-action="gallery.refresh">Refresh</button>
                    </span>
                </div>

                <!-- Inside a group: Back, and which group -->
                <div id="gal_path"></div>
                <!-- The banner: what is stored, and the NSFW switch -->
                <div id="gal_banner"></div>
                </div>
                <div id="gal_grid" class="gen-grid"></div>
                <div id="gal_status" class="gen-status"></div>
                <!-- Load more from Civitai (#502): at the grid's end, where the search names
                     models or versions that have more there; drawn by gallery.mjs -->
                <div id="gal_more" class="mm-load-more" hidden>
                    <span class="gal-more-row">
                        <button type="button" class="mm-btn secondary" id="gal_more_btn"
                                data-action="gallery.more">Load more from Civitai</button>
                        <button type="button" class="mm-btn secondary" id="gal_more_stop" data-action="gallery.stopMore"
                                title="Ask for no other version" hidden>Stop</button>
                    </span>
                    <span id="gal_more_said" class="mm-load-more-info" role="status"></span>
                </div>
                <!-- Scrolled near, it loads the next part -->
                <div id="gal_sentinel" class="gen-sentinel"></div>
            </div>
        """.replace("<!-- actions -->", header_actions("gallery")), elem_id="gallery_container")
        # Send's hidden buttons, if this is the first of our tabs built (#7).
        wire_send_buttons()

    return gallery_tab
