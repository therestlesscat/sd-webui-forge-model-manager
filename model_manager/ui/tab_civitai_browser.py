"""
The Civitai Browser tab's markup.

Static HTML only: every row, card and panel is filled in by
javascript/tabs/civitai_browser.mjs against the API. Gradio is used for the shell
so the tab appears in the right place - and, when it is the first of our tabs
built, for Send's hidden buttons (scheduler/load.py).
"""
import gradio as gr

from ..scheduler.load import wire_send_buttons
from .header import downloads_panel, header_actions


def create_civitai_browser_ui():
    """Create the Civitai Browser tab UI."""
    with gr.Blocks(analytics_enabled=False) as civitai_browser_tab:
        gr.HTML("""
            <div id="civitai_browser_app">
                <!-- Header -->
                <div class="cb-header">
                    <h2>Civitai Browser</h2>
                    <!-- The settings window: one, shared with the Model Manager -->
                    <!-- actions -->
                </div>

                <!-- Shown only when Civitai cannot be asked properly -->
                <div id="cb_api_key_warning" class="mm-banner" style="display: none;">
                    <span class="mm-banner-icon">!</span>
                    <span>
                        <strong>No Civitai API key.</strong>
                        Searches are limited to 0.5 requests per second instead of 6,
                        image prompts cannot be fetched at all, and some models refuse
                        to download.
                        <button type="button" class="mm-banner-link" data-action="settings.open" data-focus="model_manager_civitai_api_key">Set one in the settings</button>, under Civitai account.
                    </span>
                </div>

                <!-- Notes to the user per release: filled by shared/notes.mjs -->
                <div id="cb_notes" class="mm-notes"></div>

                <!-- Filter bar -->
                <div class="cb-filters">
                    <div class="filter-row">
                        <div class="filter-group">
                            <label>Type</label>
                            <div class="cb-multiselect" id="cb_type_dropdown">
                                <div class="cb-multiselect-display" data-action="civitaiBrowser.toggleTypeDropdown">
                                    <span id="cb_type_display">Checkpoint</span>
                                    <span class="cb-multiselect-arrow">▼</span>
                                </div>
                                <!-- One row is picked unless Select several is ticked (#341).
                                     The type rows stand in until Civitai's own list replaces
                                     them; the LoRA row is Civitai's kinds of LoRA, shown in
                                     their place when the setting combines them. -->
                                <div class="cb-multiselect-panel" id="cb_type_panel">
                                    <label class="cb-multiselect-item"><input type="checkbox" value=""> All</label>
                                    <label class="cb-multiselect-item" data-type-row><input type="checkbox" value="Checkpoint" checked> Checkpoint</label>
                                    <label class="cb-multiselect-item" data-type-row data-lora-row hidden><input type="checkbox" value="LORA,LoCon,DoRA"> LoRA, every kind</label>
                                    <label class="cb-multiselect-item" data-type-row data-lora-kind><input type="checkbox" value="LORA"> LORA</label>
                                    <label class="cb-multiselect-item" data-type-row><input type="checkbox" value="TextualInversion"> Embedding</label>
                                    <label class="cb-multiselect-item" data-type-row><input type="checkbox" value="VAE"> VAE</label>
                                    <label class="cb-multiselect-item" data-type-row><input type="checkbox" value="Controlnet"> ControlNet</label>
                                    <label class="cb-multiselect-item" data-type-row><input type="checkbox" value="Upscaler"> Upscaler</label>
                                    <div class="cb-multiselect-divider"></div>
                                    <label class="cb-multiselect-item"><input type="checkbox" id="cb_type_several"> Select several</label>
                                </div>
                            </div>
                        </div>
                        <div class="filter-group">
                            <label>Checkpoint Type</label>
                            <select id="cb_checkpoint_type" title="Only applies when Type includes Checkpoint">
                                <option value="">All</option>
                                <option value="Trained">Trained</option>
                                <option value="Merge">Merge</option>
                            </select>
                        </div>
                        <!-- The options are split by who acts on them: Civitai, in the
                             search itself, or this extension, checking what the search
                             returned. Each takes only the width its checkboxes need. -->
                        <div class="filter-group filter-group-compact">
                            <label>API Options</label>
                            <div class="filter-checkboxes">
                                <label class="cb-checkbox-label" title="Asks Civitai to include the models it rates NSFW. Unticked, Civitai leaves those out and shows only the safe images of the rest - but most of the models it still lists have NSFW images in their galleries. For those, see Only Show Models with SFW images.">
                                    <input type="checkbox" id="cb_nsfw"> Include NSFW models
                                </label>
                            </div>
                        </div>
                        <div class="filter-group filter-group-compact">
                            <label>Post-processing Options</label>
                            <div class="filter-checkboxes">
                                <label class="cb-checkbox-label" id="cb_sfw_only_label" title="Leaves out models whose first 20 example images include anything rated above PG-13, or not rated at all, and models with no images, since nothing shows those are safe. Civitai cannot filter on this, so each model is checked here - one request per model, remembered for a few hours. Most Civitai models have NSFW images, so a page often comes back short: press Next to keep looking.">
                                    <input type="checkbox" id="cb_sfw_only"> Only Show Models with SFW images
                                </label>
                                <label class="cb-checkbox-label" title="Only show models whose images have a prompt plus steps/sampler/CFG. Slower: each model is checked against Civitai.">
                                    <input type="checkbox" id="cb_require_prompt"> Only with usable prompts
                                </label>
                                <label class="cb-checkbox-label" id="cb_hide_owned_label" title="Leaves out the models you have a file of in this WebUI's folders, the ones marked Owned, and fills the page from the rest - except one Civitai has a newer version of, which stays, marked New version. Pick a Base Model to keep only those with a newer version for it. Owned means your library here, not a paid version bought on Civitai. Free: no extra requests, though a search that is mostly owned may need more searches to fill a page.">
                                    <input type="checkbox" id="cb_hide_owned"> Hide models in my library
                                </label>
                                <!-- The paid switch (#385, #437): Show, Hide, Only, the
                                     galleries' segmented control. Each part has its own
                                     tooltip, as the pointer shows the part's, not the holder's.
                                     Hidden since 0.92.10: what it reads of Civitai no longer
                                     works, and while hidden every search shows every model
                                     (paidMode). -->
                                <div class="filter-seg" id="cb_paid_switch" hidden>
                                    <span class="filter-seg-name">Paid and Early Access</span>
                                    <div class="mm-settings-seg" role="radiogroup" aria-label="Paid and Early Access models">
                                        <label class="mm-settings-seg-option" id="cb_paid_show_label" title="Shows every model, paid or not, as Civitai lists them.">
                                            <input type="radio" name="cb_paid" id="cb_paid_show" value="show" checked><span>Show</span>
                                        </label>
                                        <label class="mm-settings-seg-option" id="cb_paid_hide_label" title="Leaves out models whose card shows a version that costs Buzz, for good (Paid) or until a date (Early Access), and fills the page from the rest. A version you bought is left out too: press Show to see it. It takes up to 5 searches of 100 models to fill a page, and with a Civitai API key it asks Civitai once more for each model it keeps that has a paid older version, to mark the versions you bought.">
                                            <input type="radio" name="cb_paid" id="cb_paid_hide" value="hide"><span>Hide</span>
                                        </label>
                                        <label class="mm-settings-seg-option" id="cb_paid_only_label" title="Keeps only models with a version that costs Buzz, for good (Paid) or until a date (Early Access), and fills the page with them. A card shows its model's first such version in the order Civitai lists them, and, with a Civitai API key set, its price once the page is in. A version you bought counts too. Normally it takes up to 5 searches to fill a page; with an API key it asks Civitai once more for each model it keeps, to mark the versions you bought, once for the page's prices, and once for a model's other prices when you open it. Paid models are rare in some searches - about 2 in 100 LoRAs sorted by Highest Rated - so a page can come back short: press Next to keep looking, or turn on Fill each page with models when keeping only paid ones in the settings, under What is hidden.">
                                            <input type="radio" name="cb_paid" id="cb_paid_only" value="only"><span>Only</span>
                                        </label>
                                    </div>
                                </div>
                            </div>
                        </div>
                        <div class="filter-group-bordered">
                            <div class="filter-group">
                                <label>Period</label>
                                <select id="cb_period">
                                    <option value="AllTime">All Time</option>
                                    <option value="Year">Year</option>
                                    <option value="Month">Month</option>
                                    <option value="Week">Week</option>
                                    <option value="Day">Day</option>
                                </select>
                            </div>
                            <div class="filter-group filter-group-wide">
                                <label>Sort</label>
                                <select id="cb_sort">
                                    <option value="Most Downloaded">Most Downloaded</option>
                                    <option value="Highest Rated">Highest Rated</option>
                                    <option value="Most Liked">Most Liked</option>
                                    <option value="Most Collected">Most Collected</option>
                                    <option value="Most Discussed">Most Discussed</option>
                                    <option value="Most Images">Most Images</option>
                                    <option value="Newest">Newest</option>
                                    <option value="Oldest">Oldest</option>
                                </select>
                            </div>
                        </div>
                        <!-- Search ends the row, half its width at least: beside Period and
                             Sort when their line has that free, else on a line of its own
                             (#217). -->
                        <div class="filter-group filter-group-fill">
                            <label>Search</label>
                            <input type="text" id="cb_search" placeholder="Search models...">
                        </div>
                    </div>
                    <details class="mm-advanced" id="cb_advanced">
                        <summary class="mm-advanced-summary">Advanced filters</summary>
                        <div class="filter-row">
                            <div class="filter-group">
                                <label>Base Model</label>
                                <select id="cb_base_model">
                                    <option value="">All</option>
                                    <option value="Flux.1 D">Flux.1 D</option>
                                    <option value="Flux.1 S">Flux.1 S</option>
                                    <option value="HiDream">HiDream</option>
                                    <option value="Illustrious">Illustrious</option>
                                    <option value="NoobAI">NoobAI</option>
                                    <option value="Pony">Pony</option>
                                    <option value="Qwen">Qwen</option>
                                    <option value="SD 1.4">SD 1.4</option>
                                    <option value="SD 1.5">SD 1.5</option>
                                    <option value="SD 1.5 Hyper">SD 1.5 Hyper</option>
                                    <option value="SD 2.1">SD 2.1</option>
                                    <option value="SDXL 1.0">SDXL 1.0</option>
                                    <option value="SDXL 1.0 LCM">SDXL 1.0 LCM</option>
                                    <option value="SDXL Lightning">SDXL Lightning</option>
                                    <option value="Wan Video 2.2 I2V-A14B">Wan Video 2.2 I2V-A14B</option>
                                    <option value="Wan Video 2.2 T2V-A14B">Wan Video 2.2 T2V-A14B</option>
                                    <option value="ZImageTurbo">ZImageTurbo</option>
                                    <option value="Other">Other</option>
                                </select>
                            </div>
                            <div class="filter-group filter-group-compact" title="Size of the latest version's primary file. Civitai cannot filter on this, so results are checked here - a narrow range can take a few searches to fill a page.">
                                <label>File Size (GB)</label>
                                <div class="filter-range">
                                    <input type="number" id="cb_min_size" min="0" step="0.1" placeholder="Min">
                                    <span>-</span>
                                    <input type="number" id="cb_max_size" min="0" step="0.1" placeholder="Max">
                                </div>
                            </div>
                            <div class="filter-group filter-group-half">
                                <label>Tag (only a single tag is allowed by the Civitai API)</label>
                                <div class="cb-tag-container">
                                    <!-- The chosen tag, as a chip; the box comes back when it is removed. -->
                                    <div class="cb-tag-selected" id="cb_tag_selected" style="display: none;">
                                        <span class="cb-tag-chip">
                                            <span class="cb-tag-chip-name" id="cb_tag_chip_name"></span>
                                            <button type="button" class="cb-tag-chip-remove" id="cb_tag_chip_remove" title="Remove tag" aria-label="Remove tag">&times;</button>
                                        </span>
                                    </div>
                                    <input type="text" id="cb_tag_input" placeholder="Type to search tags..." autocomplete="off">
                                    <div class="cb-tag-dropdown" id="cb_tag_dropdown"></div>
                                </div>
                            </div>
                        </div>
                    </details>
                    <!-- The same row the Model Manager puts its actions on. "I'm
                         feeling lucky" turns Search into Draw, and greys out what a draw
                         cannot use (syncLucky in civitai_browser.mjs); Start over shows
                         while it is ticked, and forgets the models drawn so far (#191).
                         Each checkbox and what it shows are one set, boxed while it is
                         ticked (#281). The status line leads the row, at its left: it
                         takes the room the buttons leave, and wraps beside them (#217). -->
                    <div class="filter-buttons-row">
                        <div id="cb_status" class="cb-status">
                            Click 'Search' to browse Civitai models.
                        </div>
                        <span class="filter-buttons-set" id="cb_lucky_set">
                            <label class="mm-checkbox-label" id="cb_lucky_label"
                                   title="Search becomes Draw: a page of models drawn at random from all of Civitai, every model the filters allow equally likely. It uses Type, Checkpoint Type, Base Model, Tag, Period and Include NSFW models; the search text, the sort and the post-processing options are set aside while it is ticked. A draw leaves out the models drawn before it, under the same filters, and those in your library.">
                                <input type="checkbox" id="cb_lucky" data-action="civitaiBrowser.feelingLucky"> I'm feeling lucky
                            </label>
                            <button type="button" id="cb_start_over_btn" class="mm-btn secondary" style="display: none" disabled
                                    data-action="civitaiBrowser.startOver"
                                    title="Nothing drawn yet: there is nothing to start over from.">Start over</button>
                        </span>
                        <!-- Select (#223): a tick on each card, kept across this search's
                             pages, and Download selected - each model through the
                             same Download a press on it uses (civitai_browser.mjs). -->
                        <span class="filter-buttons-set" id="cb_select_set">
                            <label class="mm-checkbox-label" id="cb_select_label"
                                   title="Tick models, on any page of this search, then download them all with one press. Each downloads its newest version, as its card shows.">
                                <input type="checkbox" id="cb_select" data-action="civitaiBrowser.selecting"> Select
                            </label>
                            <span id="cb_select_bar" class="mm-select-bar" hidden></span>
                        </span>
                        <button type="button" id="cb_save_search_btn" class="mm-btn secondary"
                                title="Save these filters as the search this tab opens with. Right-click to clear it.">Save Search</button>
                        <button type="button" id="cb_search_btn" class="cb-btn primary" data-action="civitaiBrowser.search">Search</button>
                    </div>
                </div>

                <!-- While "Only Show Models with SFW images" is on: what it does, and why a
                     page comes back short. The text is the checkbox's tooltip,
                     filled in by civitai_browser.mjs so the two cannot differ. -->
                <div id="cb_sfw_only_banner" class="mm-banner" style="display: none;">
                    <span class="mm-banner-icon">i</span>
                    <span><strong>Only Show Models with SFW images is on.</strong>
                        <span id="cb_sfw_only_banner_text"></span>
                        <span id="cb_sfw_only_banner_setting">To fill every page anyway, turn on
                            <button type="button" class="mm-banner-link" data-action="settings.open" data-focus="model_manager_civitai_sfw_fill_page">Fill each page with models when hiding NSFW models</button>
                            in the settings, under What is hidden - not recommended:
                            one page can take hundreds of requests and several minutes.</span>
                        <span id="cb_sfw_only_banner_model" class="mm-banner-note"></span></span>
                </div>

                <!-- Model Grid -->
                <div id="cb_grid" class="model-grid">
                    <div class="model-grid-empty">Click 'Search' to browse Civitai models.</div>
                </div>

                <!-- Download Progress (fixed location between grid and details) -->
                <!-- downloads -->

                <!-- Model Details (shown when model selected) -->
                <div id="cb_details" class="model-details" style="display: none;">
                    <!-- Details populated by JS -->
                </div>

                <!-- Model Images (shown when model selected) -->
                <div id="cb_images" class="model-images" style="display: none;">
                    <!-- Images populated by JS -->
                </div>
            </div>
        """.replace("<!-- actions -->", header_actions("civitai_browser"))
          .replace("<!-- downloads -->", downloads_panel("cb")), elem_id="civitai_browser_container")
        # Send's hidden buttons, if this is the first of our tabs built (#7).
        wire_send_buttons()

    return civitai_browser_tab
